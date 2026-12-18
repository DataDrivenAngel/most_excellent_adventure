import assert from "node:assert/strict";
import test from "node:test";
import { play } from "./.helpers/seeded-play.js";

// Seeded play on the starter, one of four files (starter, skiff, raft, lookout)
// so node runs the hulls in parallel: walking, piloting, grappling, mooring,
// refits, raw hold writes, part damage and bursts that hit every part. After
// every tick the state is plain data with finite numbers (see
// .helpers/plain-data.js), every part's health is in [0, 100], debris stays
// within its cap and the newest body is never the one dropped. On seed 1, the
// default, only the lookout fills the cap; full mode's seeds 2 and 3 fill it on
// the lookout and the raft. debris-eviction.test.js overflows it. Every 500
// ticks and at the end a JSON copy of each plain part equals it. Two runs with
// one seed are identical.
// Kept short for the suite: 1 seed x 2000 ticks, plus the repeat run.
// Set SKYLARK_FULL_SOAK=1 to play seeds 1, 2 and 3.

const FULL = process.env.SKYLARK_FULL_SOAK === "1";
const SEEDS = FULL ? [1, 2, 3] : [1];

test("seeded play on the starter keeps state finite, healthy, bounded and repeatable", () => {
  for (const seed of SEEDS) {
    const a = play(seed, "starter");
    assert.equal(a.error, undefined, `seed ${seed}: ${a.error}`);
    if (seed === SEEDS[0])
      assert.equal(play(seed, "starter").final, a.final, `seed ${seed} diverged`);
  }
});
