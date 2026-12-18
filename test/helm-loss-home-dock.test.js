import assert from "node:assert/strict";
import test from "node:test";
import { dockContact } from "../src/contact.js";
import { example } from "../src/hull.js";
import { attach, createState, install, step, toggleHelm } from "../src/sim.js";
import { docks } from "../src/terrain.js";
import { helmId, islandAt, LANDS_ON, standingOn, walkOff, watch } from "./.helpers/helm-loss.js";

// Helm loss on the skiff at the home dock: by a dock strike, while roped, and
// then walking from the landing. The pilot is set down on the home dock's
// island; a short step in any of 8 directions stays on the island, and walking
// off in any of 8 settles with no respawn loop. The far dock is in
// helm-loss-far-dock.test.js, so node runs the two in parallel. Fixed inputs
// only. Set SKYLARK_FULL_SOAK=1 to watch the landings 10 s instead of 2 s.

const FULL = process.env.SKYLARK_FULL_SOAK === "1";
const PLACE = "the home dock";
const SETTLE = FULL ? 600 : 120;

test("a dock strike that breaks the helm sets the pilot down on the dock island", () => {
  const s = createState();
  install(s, example(false), true);
  toggleHelm(s);
  const helm = helmId(s.ship.parts);
  s.ship.parts[helm].health = 1;
  const dock = docks[0];
  s.ship.pos.set(dock.x + 3, dock.y, dock.z);
  s.ship.vel.set(-8, 0, 0);
  assert.equal(dockContact(s.ship)?.part, helm, "fixture: the helm takes the strike");
  step(s, {});
  assert.equal(s.ship.impact.part, helm);
  assert.equal(s.piloting, false);
  assert.equal(standingOn(s), "island");
  assert.equal(islandAt(s.player.pos), LANDS_ON[PLACE], "the home dock's island");
  watch(s, SETTLE);
});

test("a helm lost while the player hangs on a rope leaves the rope alone", () => {
  const s = createState();
  install(s, example(false), true);
  attach(s, 0);
  assert.ok(s.player.rope, "fixture: roped to a ring");
  for (let i = 0; i < 30; i++) step(s, {});
  const before = s.player.pos.clone();
  s.ship.parts[helmId(s.ship.parts)].health = 0;
  step(s, {});
  assert.ok(s.player.rope, "the ring rope still holds");
  assert.ok(s.player.pos.distanceTo(before) < 1, "no teleport while roped");
});

test("after helm loss at the home dock, a short step in any of 8 directions stays on the island", () => {
  for (let k = 0; k < 8; k++) {
    const { s } = walkOff(PLACE, k, 15, SETTLE);
    assert.equal(standingOn(s), "island", `direction ${k}`);
  }
});

test("after helm loss at the home dock, walking off in any direction settles with no respawn loop", () => {
  for (let k = 0; k < 8; k++) {
    const { s, idleTeleports } = walkOff(PLACE, k, 120);
    assert.equal(idleTeleports, 0, `direction ${k}: respawned while idle`);
    assert.ok(standingOn(s), `direction ${k}: ends unsupported at ${s.player.pos.toArray()}`);
  }
});
