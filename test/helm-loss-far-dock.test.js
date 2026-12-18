import assert from "node:assert/strict";
import test from "node:test";
import { islandAt, LANDS_ON, standingOn, walkOff } from "./.helpers/helm-loss.js";

// Helm loss on the skiff at the far dock sets the pilot down on the far dock's
// landing, on its island (islands[docks[1].island]; walkOff checks both at the
// loss, through lose()). Then, walking from the landing: a short step in any of
// 8 directions stays on that island, and walking off settles with no respawn
// loop. Fixed inputs only. Set SKYLARK_FULL_SOAK=1 to walk off in all 8
// directions (the default takes 2 opposite diagonals; the home dock file walks
// all 8) and to watch a short step 10 s instead of 2 s.

const FULL = process.env.SKYLARK_FULL_SOAK === "1";
const PLACE = "the far dock";
const WALK_OFF = FULL ? [0, 1, 2, 3, 4, 5, 6, 7] : [1, 5];
const SETTLE = FULL ? 600 : 120;

test("after helm loss at the far dock, a short step in any of 8 directions stays on the island", () => {
  for (let k = 0; k < 8; k++) {
    const { s } = walkOff(PLACE, k, 15, SETTLE);
    assert.equal(standingOn(s), "island", `direction ${k}`);
    assert.equal(islandAt(s.player.pos), LANDS_ON[PLACE], `direction ${k}: the far dock's island`);
  }
});

test("after helm loss at the far dock, walking off settles with no respawn loop", () => {
  for (const k of WALK_OFF) {
    const { s, idleTeleports } = walkOff(PLACE, k, 120);
    assert.equal(idleTeleports, 0, `direction ${k}: respawned while idle`);
    assert.ok(standingOn(s), `direction ${k}: ends unsupported at ${s.player.pos.toArray()}`);
  }
});
