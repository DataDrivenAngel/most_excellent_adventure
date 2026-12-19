import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { blocks, scores } from "../scripts/complexity.js";

for (const [metric, limit] of [
  ["cyclomatic", 30],
  ["cognitive", 40],
]) {
  test(`${metric} permits warnings but rejects new high scores`, () => {
    assert.equal(blocks(metric, limit), false);
    assert.equal(blocks(metric, limit + 1), true);
    assert.equal(blocks(metric, limit + 1, limit), true);
  });
  test(`${metric} ratchets after improvement`, () => {
    assert.equal(blocks(metric, limit + 5, limit + 5), false);
    assert.equal(blocks(metric, limit + 3, limit + 5), false);
    assert.equal(blocks(metric, limit + 4, limit + 3), true);
  });
}

test("both analyzers identify a nested method across line shifts and non-ASCII text", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "quality-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  copyFileSync("biome.json", join(cwd, "biome.json"));
  mkdirSync(join(cwd, "src"));
  async function analyze(n, prefix) {
    const body = "if(x) x--;\n".repeat(n);
    writeFileSync(
      join(cwd, "src", "fixture.js"),
      `${prefix}function game(){ return { tick(x){${body}} }; }`,
    );
    return scores(cwd);
  }
  const before = await analyze(41, "");
  const after = await analyze(42, "// 🎮\n\n");
  assert.deepEqual(after.map((r) => r.metric).sort(), ["cognitive", "cyclomatic"]);
  for (const row of after) {
    assert.equal(row.key, `${row.metric} src/fixture.js.game.tick`);
    const old = before.find((r) => r.key === row.key);
    assert.equal(row.score, old.score + (row.metric === "cognitive" ? 2 : 1));
    assert.ok(blocks(row.metric, row.score, old.score));
    assert.ok(!blocks(row.metric, old.score, row.score));
  }
});
