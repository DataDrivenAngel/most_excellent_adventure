import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { report } from "../.github/scripts/deployments.mjs";
import { build, previewId } from "../.github/scripts/pages.mjs";

test("Pages keeps main at the root and rebuilds only checked, current previews", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "skylark-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const main = [sha, "main"];
  const refs = [main, [sha, "a/b"], [sha, "a-b"], [sha, "<test>"], ["failed", "broken"]];
  const passes = (id) => id === sha;
  assert.throws(() => build(dir, () => false, refs), /main push check/);
  const previews = build(dir, passes, refs);
  const lobby = (path) => readFileSync(join(path, "branches/index.html"), "utf8");
  assert.match(lobby(dir), /&lt;test&gt;/);
  assert.doesNotMatch(lobby(dir), /Play <bdi>broken/);
  const links = [...lobby(dir).matchAll(/href="\.\/([a-f0-9]+)\//g)].map((m) => m[1]);
  assert.equal(new Set(links).size, 3);
  assert.deepEqual(previews, Object.fromEntries(links.map((id) => [id, sha])));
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

test("PR deployments match the published ref and commit and retry without duplicates", async () => {
  const repo = { owner: "owner", repo: "game" };
  const pull = (number, ref, sha, full_name = "owner/game") => ({
    number,
    head: { ref, sha, repo: { full_name } },
  });
  const pulls = [
    pull(8, "a/b", "tip"),
    pull(9, "a/b", "tip", "fork/game"),
    pull(10, "other", "tip"),
    pull(11, "a/b", "newer"),
  ];
  const deployments = [],
    statuses = [];
  const github = {
    paginate: async () => pulls,
    rest: {
      pulls: {},
      repos: {
        listDeployments: async ({ environment }) => ({
          data: deployments.filter((d) => d.environment === environment).reverse(),
        }),
        listDeploymentStatuses: async ({ deployment_id }) => ({
          data: statuses.filter((s) => s.deployment_id === deployment_id).reverse(),
        }),
        createDeployment: async (options) => {
          const data = { ...options, id: deployments.length + 1, sha: options.ref };
          deployments.push(data);
          return { data };
        },
        createDeploymentStatus: async (status) => statuses.push(status),
      },
    },
  };
  const id = previewId("a/b");
  const publish = (sha) => report(github, repo, "https://example.org/game/", { [id]: sha });
  await publish("tip");
  await publish("tip");
  assert.equal(deployments.length, 1);
  assert.equal(deployments[0].environment, "Skylark PR 8");
  assert.equal(deployments[0].ref, "tip");
  assert.equal(deployments[0].auto_merge, false);
  assert.equal(statuses.length, 1);
  assert.equal(statuses[0].environment_url, `https://example.org/game/branches/${id}/`);
  assert.equal(statuses[0].state, "success");
  statuses.pop();
  await publish("tip");
  assert.equal(statuses[0].deployment_id, 1);
  assert.equal(deployments.length, 1);
  pulls[0].head.sha = "next";
  await publish("next");
  assert.equal(deployments[1].ref, "next");
  assert.equal(statuses[1].deployment_id, 2);
});
