import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { build } from "../.github/scripts/pages.mjs";

test("Pages keeps main at the root and rebuilds only checked, current previews", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "skylark-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const main = [sha, "main"];
  const refs = [main, [sha, "a/b"], [sha, "a-b"], [sha, "<test>"], ["failed", "broken"]];
  const passes = (id) => id === sha;
  assert.throws(() => build(dir, () => false, refs), /main push check/);
  build(dir, passes, refs);
  const lobby = (path) => readFileSync(join(path, "branches/index.html"), "utf8");
  assert.match(lobby(dir), /&lt;test&gt;/);
  assert.doesNotMatch(lobby(dir), /Play <bdi>broken/);
  const links = [...lobby(dir).matchAll(/href="\.\/([a-f0-9]+)\//g)].map((m) => m[1]);
  assert.equal(new Set(links).size, 3);
  for (const id of links) {
    const root = join(dir, "branches", id);
    assert.deepEqual(readFileSync(join(root, "index.html")), readFileSync(join(dir, "index.html")));
    assert.ok(existsSync(join(root, "src/game.js")));
    assert.ok(!existsSync(join(root, ".github")));
  }
  const next = join(dir, "next");
  build(next, passes, [main, refs[1]]);
  assert.ok(lobby(next).includes(links[0]));
  assert.ok(!lobby(next).includes(links[1]));
});
