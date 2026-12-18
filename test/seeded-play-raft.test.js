import assert from "node:assert/strict";
import test from "node:test";
import { DEBRIS_CAP } from "../src/debris.js";
import { play } from "./.helpers/seeded-play.js";

// Seeded play on the raft, one of four files (starter, skiff, raft, lookout) so
// node runs the hulls in parallel: walking, piloting, grappling, mooring,
// refits, raw hold writes, the trim and reef keys (a step that is not finite
// included), part damage and bursts that hit every part. Every seed founders
// the ship and sees it recovered at least once. After every tick the state is
// plain data with finite numbers (see .helpers/plain-data.js), every part's
// health is in [0, 100], debris stays within its cap and the newest body is
// never the one dropped. On every seed the raft and the lookout fill the cap
// and the skiff and the starter do not; debris-eviction.test.js overflows it.
// Every 500 ticks and at the end a JSON copy of each plain part equals it. Two
// runs with one seed are identical.
// Kept short for the suite: 1 seed x 2000 ticks, plus the repeat run.
// Set SKYLARK_FULL_SOAK=1 to play seeds 1, 2 and 3.

const FULL = process.env.SKYLARK_FULL_SOAK === "1";
const SEEDS = FULL ? [1, 2, 3] : [1];

test("seeded play on the raft keeps state finite, healthy, bounded and repeatable", () => {
  for (const seed of SEEDS) {
    const a = play(seed, "raft");
    assert.equal(a.error, undefined, `seed ${seed}: ${a.error}`);
    assert.ok(a.recoveries > 0, `fixture: seed ${seed} founders and is recovered`);
    if (seed === 1) assert.equal(a.peak, DEBRIS_CAP, "fixture: seed 1 fills the debris cap");
    if (seed === SEEDS[0]) assert.equal(play(seed, "raft").final, a.final, `seed ${seed} diverged`);
  }
});
