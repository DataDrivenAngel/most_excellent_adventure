import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

function checked(sha) {
  const repo = process.env.GITHUB_REPOSITORY;
  const runs = execFileSync("gh", [
    "api",
    `repos/${repo}/actions/workflows/check.yml/runs?event=push&head_sha=${sha}&per_page=1`,
    "--jq",
    ".workflow_runs[0].conclusion",
  ]);
  return runs.toString().trim() === "success";
}

// Read regular blobs directly. Never check out or execute a preview branch.
function copyGame(sha, destination) {
  const files = execFileSync("git", ["ls-tree", "-rz", sha], { encoding: "utf8" });
  for (const entry of files.split("\0")) {
    const match =
      /^100(?:644|755) blob ([a-f0-9]+)\t(index\.html|playground\.html|style\.css|(?:src|vendor|assets)\/[a-zA-Z0-9_./-]+)$/.exec(
        entry,
      );
    if (!match) continue;
    const [, blob, path] = match;
    if (path.split("/").some((part) => part.startsWith("."))) continue;
    const file = join(destination, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      execFileSync("git", ["cat-file", "blob", blob], { maxBuffer: 64 * 1024 * 1024 }),
    );
  }
}

function remoteBranches() {
  const refs = execFileSync(
    "git",
    ["for-each-ref", "--format=%(objectname) %(refname:strip=3)", "refs/remotes/origin"],
    { encoding: "utf8" },
  );
  return refs
    .trim()
    .split("\n")
    .map((line) => line.split(" "));
}

export function previewId(name) {
  return createHash("sha256").update(name).digest("hex").slice(0, 16);
}

export function build(output, passes, branches = remoteBranches()) {
  const main = branches.find(([, name]) => name === "main")?.[0];
  if (!main || !passes(main)) throw new Error("Waiting for a successful main push check");
  copyGame(main, output);
  const lobby = join(output, "branches");
  mkdirSync(lobby, { recursive: true });
  const rows = [];
  const previews = {};
  for (const [sha, name] of branches) {
    if (name === "HEAD" || name === "main") continue;
    const label = name.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const title = `<bdi>${label}</bdi> <small>${sha.slice(0, 8)}</small>`;
    if (!passes(sha)) {
      rows.push(`<li>${title} · awaiting a passing check</li>`);
      continue;
    }
    const id = previewId(name);
    copyGame(sha, join(lobby, id));
    previews[id] = sha;
    rows.push(`<li><a href="./${id}/">Play ${title}</a></li>`);
  }
  writeFileSync(
    join(lobby, "index.html"),
    `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Skylark playtests</title>
<style>
body{background:#102337;color:#fbf6e8;font:1.1rem system-ui;max-width:46rem;margin:8vh auto;padding:0 5%;overflow-wrap:anywhere}
a{color:#92ead4} ul{list-style:none;padding:0} li{border-top:1px solid #456078;padding:1rem 0}
small{font-family:monospace;color:#fed08f}
</style>
<h1>Skylark playtests</h1>
<a href="../">Play main <small>${main.slice(0, 8)}</small></a>
<h2>Development branches</h2>
<ul>${rows.join("\n") || "<li>No development branches yet.</li>"}</ul></html>`,
  );
  return previews;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const previews = build("_site", checked);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `previews=${JSON.stringify(previews)}\n`);
}
