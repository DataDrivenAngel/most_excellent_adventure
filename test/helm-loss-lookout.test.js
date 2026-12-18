import assert from "node:assert/strict";
import test from "node:test";
import { lose, MOTIONS, PLACES, standingOn, watch } from "./.helpers/helm-loss.js";

// Helm loss on the lookout, one of three files (skiff, raft, lookout) so node
// runs the hulls in parallel. The lookout loses its helm near each dock, far
// from both, over an island and under one, while idle, at full thrust or
// climbing, and just after casting off. After the loss the player stands on
// something every tick of the watch, never inside an island. Fixed inputs only.
// Set SKYLARK_FULL_SOAK=1 to watch each landing for 5 s instead of 2 s.

const FULL = process.env.SKYLARK_FULL_SOAK === "1";
const WATCH = FULL ? 300 : 120;

test("lookout: helm loss anywhere, at any motion, ends standing on solid ground", () => {
  for (const place of Object.keys(PLACES)) {
    for (const [motion, input] of Object.entries(MOTIONS)) {
      const s = lose("lookout", place, input, false);
      assert.equal(s.piloting, false, `${place}, ${motion}: still piloting`);
      watch(s, WATCH);
    }
  }
});

test("lookout: helm loss straight after casting off ends standing on the dock island", () => {
  for (const place of ["the home dock", "the far dock"]) {
    const s = lose("lookout", place, { thrust: 1 }, true);
    assert.equal(standingOn(s), "island", place);
    watch(s, WATCH);
  }
});
