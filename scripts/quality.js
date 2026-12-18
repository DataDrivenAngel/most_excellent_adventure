import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

export const limits = { cyclomatic: 30, cognitive: 40 };
const registry = "complexity-exceptions.json";

export function snapshot(ref) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
  const names = ref
    ? git("ls-tree", "--name-only", ref, "--", registry, "tsconfig.json").split("\n")
    : [];
  function read(file, fallback) {
    if (!ref) return JSON.parse(readFileSync(file, "utf8"));
    return names.includes(file) ? JSON.parse(git("show", `${ref}:${file}`)) : fallback;
  }
  return {
    entries: read(registry, []),
    modules: read("tsconfig.json", { include: [] }).include.length,
  };
}

export function changes(before, after) {
  return after.filter((entry) => !before.some((old) => isDeepStrictEqual(old, entry)));
}

export function validate(entries, rows, changed, today = new Date().toISOString().slice(0, 10)) {
  const caps = new Map();
  for (const entry of entries) {
    const { key, max, reason, protectedBy, reviewAfter } = entry;
    const row = rows.find((r) => r.key === key);
    const invalid = (msg) => {
      throw new Error(`${registry} — ${key} — ${msg}`);
    };
    if (!row || row.score <= limits[row.metric])
      invalid("Remove obsolete exception or check the exact metric and function");
    if (caps.has(key)) invalid("Duplicate exception");
    if (
      !Number.isSafeInteger(max) ||
      max < row.score ||
      (changed.includes(entry) && max !== row.score)
    )
      invalid("Set max to the measured score");
    if (typeof reason !== "string" || !reason.trim())
      invalid("Explain why this logic belongs together");
    if (
      !/^test\/[\w.-]+\.test\.js$/.test(protectedBy) ||
      !existsSync(protectedBy) ||
      !lstatSync(protectedBy).isFile() ||
      !readFileSync(protectedBy, "utf8").trim()
    )
      invalid("Reference a regression test in test/");
    if (
      !/^\d{4}-\d\d-\d\d$/.test(reviewAfter) ||
      !Number.isFinite(Date.parse(reviewAfter)) ||
      new Date(reviewAfter).toISOString().slice(0, 10) !== reviewAfter
    )
      invalid("Use a calendar date YYYY-MM-DD");
    if (reviewAfter <= today) {
      if (changed.includes(entry)) invalid("Provide a future review date");
      console.warn(`::warning::Review due for ${key} since ${reviewAfter}`);
    }
    caps.set(key, max);
  }
  // Only newly requested ceilings can lift the base. The review job gates those.
  return new Map(changed.map((e) => [e.key, e.max]));
}

export function totals(rows, { entries, modules }) {
  const high = new Set(),
    all = new Set();
  for (const { metric, key, score } of rows) {
    const name = key.slice(metric.length + 1);
    all.add(name);
    if (score > limits[metric]) high.add(name);
  }
  const peak = (metric) =>
    Math.max(0, ...rows.filter((r) => r.metric === metric).map((r) => r.score));
  return {
    "High-complexity functions": high.size,
    "Moderate-complexity functions": all.size - high.size,
    "Peak flagged cyclomatic score": peak("cyclomatic"),
    "Peak flagged cognitive score": peak("cognitive"),
    "Registered exceptions": entries.length,
    "Explicit checkJs modules": modules,
  };
}

export function summary(before, after, pending) {
  const lines = [
    "## Code quality",
    "",
    "| Measure | Base | Current | Change |",
    "| --- | ---: | ---: | ---: |",
  ];
  for (const [label, value] of Object.entries(after)) {
    const delta = value - before[label];
    lines.push(`| ${label} | ${before[label]} | ${value} | ${delta > 0 ? "+" : ""}${delta} |`);
  }
  lines.push(
    "",
    "Each function counts once at its highest severity. A zero peak means no scores exceeded the warning threshold.",
    "",
    `New or revised exceptions requiring independent PR approval: ${pending}.`,
    "",
  );
  return lines.join("\n");
}

export function approved(reviews, author, head) {
  const latest = new Map();
  for (const review of reviews) {
    if (!["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(review.state)) continue;
    latest.set(review.user?.login, review);
  }
  return [...latest.values()].some(
    (r) =>
      r.state === "APPROVED" &&
      r.commit_id === head &&
      r.user?.type === "User" &&
      r.user.login !== author &&
      ["OWNER", "MEMBER", "COLLABORATOR"].includes(r.author_association),
  );
}

// This job runs without installing dependencies or executing the game.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { BASE, PR, AUTHOR, HEAD_SHA, GITHUB_REPOSITORY } = process.env;
  if (changes(snapshot(BASE).entries, snapshot().entries).length) {
    const data = execFileSync(
      "gh",
      ["api", "--paginate", "--slurp", `repos/${GITHUB_REPOSITORY}/pulls/${PR}/reviews`],
      { encoding: "utf8" },
    );
    if (!approved(JSON.parse(data).flat(), AUTHOR, HEAD_SHA)) {
      console.error(
        "::error::New or revised complexity exceptions need independent approval on the latest commit. Re-run this job after approval.",
      );
      process.exitCode = 1;
    }
  }
}
