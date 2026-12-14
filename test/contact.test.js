import assert from "node:assert/strict";
import test from "node:test";
import { createState, deckLocal, step, toggleHelm } from "../src/sim.js";
import { Vector3 } from "../vendor/three.core.min.js";

function approach(height, z = 0) {
  const state = createState();
  state.ship.pos.set(1, height, z);
  state.ship.altitude = height;
  state.ship.yaw = -Math.PI / 2;
  toggleHelm(state);
  return state;
}

test("full thrust into a cliff deflects the hull and reverse clears it", () => {
  const s = approach(-1);
  for (let i = 0; i < 125; i++) step(s, { thrust: 1 });
  assert.equal(s.ship.impact?.part, "hull");
  assert.ok(s.ship.pos.z < 5 && s.ship.vel.z < 3);
  assert.ok(deckLocal(s.ship, s.player.pos).distanceTo(new Vector3(-3.5, 0, 0.96)) < 1e-6);
  for (let i = 0; i < 175; i++) step(s, { thrust: -1 });
  assert.ok(s.ship.pos.z < 0);
});

test("the ship clears the same island at altitude", () => {
  const s = approach(6);
  for (let i = 0; i < 240; i++) {
    step(s, { thrust: 1 });
    assert.equal(s.ship.impact, null);
  }
  assert.ok(s.ship.pos.z > 20);
});

test("the keel rests on the meadow and can lift off again", () => {
  const s = approach(6, 12);
  for (let i = 0; i < 210; i++) step(s, { lift: -1 });
  assert.ok(Math.abs(s.ship.pos.y - 1.88) < 0.01);
  for (let i = 0; i < 120; i++) step(s, { lift: 1 });
  assert.ok(s.ship.pos.y > 5);
});

test("the mast stops a climb from below the island", () => {
  const s = approach(-12, 12);
  for (let i = 0; i < 60; i++) step(s, { lift: 1 });
  assert.equal(s.ship.impact?.part, "mast");
  assert.ok(s.ship.pos.y < -10);
});
