import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import ts from "typescript";

import { changes, limits, snapshot, summary, totals, validate } from "./quality.js";

const rule = "complexity/noExcessiveCognitiveComplexity";

// Match by lexical scope, not line number. Disambiguate repeated callbacks.
function functionAt(file, source, position) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const names = new Map();
  let result;
  function visit(node, scope) {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) {
      const name = node.name?.getText() ?? node.parent.name?.getText() ?? "<anonymous>";
      const key = `${scope}.${name}`;
      const count = (names.get(key) ?? 0) + 1;
      names.set(key, count);
      scope = count === 1 ? key : `${key}#${count}`;
      if (node.getStart() <= position && position < node.end) result = scope;
    }
    ts.forEachChild(node, (child) => visit(child, scope));
  }
  visit(tree, file);
  if (!result) throw new Error(`Unmapped diagnostic in ${file} at ${position}`);
  return result;
}

function measure(metric, file, source, position, message) {
  const match = /complexity of (\d+)/i.exec(message);
  if (!match) throw new Error(message);
  const key = `${metric} ${functionAt(file, source, position)}`;
  return {
    key,
    metric,
    file,
    line: source.slice(0, position).split("\n").length,
    score: Number(match[1]),
  };
}

export async function scores(cwd) {
  const eslint = new ESLint({
    cwd,
    overrideConfigFile: true,
    allowInlineConfig: false,
    overrideConfig: { rules: { complexity: ["warn", 15] } },
  });
  const rows = [];
  for (const { filePath, messages, source } of await eslint.lintFiles(["src/**/*.js"])) {
    const file = relative(cwd, filePath).split(sep).join("/");
    for (const m of messages) {
      if (m.ruleId !== "complexity") throw new Error(`${file}: ${m.message}`);
      const start = source.split("\n", m.line - 1).join("\n").length + (m.line > 1 ? 1 : 0);
      rows.push(measure("cyclomatic", file, source, start + m.column - 1, m.message));
    }
  }
  const output = execFileSync(
    process.execPath,
    [
      resolve("node_modules/@biomejs/biome/bin/biome"),
      "lint",
      `--only=${rule}`,
      "--reporter=json",
      "--max-diagnostics=none",
      "src",
    ],
    { cwd, maxBuffer: 32 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] },
  );
  const { diagnostics, summary } = JSON.parse(output);
  if (summary.errors || summary.diagnosticsNotPrinted || summary.skipped)
    throw new Error("Incomplete Biome analysis");
  for (const d of diagnostics) {
    if (d.category !== `lint/${rule}`) throw new Error(d.description);
    const { path, sourceCode, span } = d.location;
    // Biome reports UTF-8 bytes, TypeScript uses UTF-16 offsets.
    const pos = Buffer.from(sourceCode).subarray(0, span[0]).toString().length;
    rows.push(measure("cognitive", path.file.split(sep).join("/"), sourceCode, pos, d.description));
  }
  return rows;
}

// Read only source blobs. Never run scripts or install packages from the base.
async function baseline(ref) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
  const sha = git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`).trim();
  const cwd = mkdtempSync(join(tmpdir(), "game-quality-"));
  try {
    copyFileSync("biome.json", join(cwd, "biome.json"));
    const files = git("ls-tree", "-rz", "--name-only", sha, "--", "src")
      .split("\0")
      .filter((f) => f.endsWith(".js"));
    if (!files.length) return [];
    for (const file of files) {
      mkdirSync(dirname(join(cwd, file)), { recursive: true });
      writeFileSync(join(cwd, file), git("show", `${sha}:${file}`));
    }
    return await scores(cwd);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

export function blocks(metric, score, previous = 0, approvedMax = 0) {
  return score > limits[metric] && score > previous && score > approvedMax;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ref = process.env.QUALITY_BASE || "HEAD";
  const oldRows = await baseline(ref);
  const rows = await scores(process.cwd());
  const basePolicy = snapshot(ref),
    policy = snapshot();
  const changed = changes(basePolicy.entries, policy.entries);
  const report = summary(totals(oldRows, basePolicy), totals(rows, policy), changed.length);
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  const requested = validate(policy.entries, rows, changed);
  const before = new Map(oldRows.map((row) => [row.key, row.score]));
  for (const { key, file, line, metric, score } of rows) {
    const previous = before.get(key);
    const failed = blocks(metric, score, previous, requested.get(key));
    const level = failed ? "error" : "warning";
    const label = process.env.GITHUB_ACTIONS
      ? `::${level} file=${file},line=${line}::`
      : `${level}: `;
    const base = previous ?? "below warning or new";
    console.log(`${label}${key} = ${score} (base ${base}, limit ${limits[metric]})`);
    if (failed) process.exitCode = 1;
  }
}
