import assert from "node:assert/strict";
import test from "node:test";
import { islandAt, LANDS_ON, lose, PRESETS, standingOn, watch } from "./.helpers/helm-loss.js";

// Helm loss straight after casting off from either dock, on every hull preset
// with a helm tile: the pilot is set down on the island of the dock just left
// (home or far) and stands on something every tick of the watch, never inside
// an island. Fixed inputs only. Set SKYLARK_FULL_SOAK=1 to watch each landing
// for 5 s instead of 2 s.

const FULL = process.env.SKYLARK_FULL_SOAK === "1";
const WATCH = FULL ? 300 : 120;

for (const hull of Object.keys(PRESETS)) {
  test(`${hull}: helm loss straight after casting off ends standing on the dock island`, () => {
    for (const place of ["the home dock", "the far dock"]) {
      const s = lose(hull, place, { thrust: 1 }, true);
      assert.equal(standingOn(s), "island", place);
      assert.equal(islandAt(s.player.pos), LANDS_ON[place], `${place}: that dock's island`);
      watch(s, WATCH);
    }
  });
}
