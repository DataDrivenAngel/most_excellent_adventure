import assert from "node:assert/strict";
import test from "node:test";
import { createState, step, toggleHelm } from "../src/sim.js";

// Step 3 wiring: a set wind vector plus a raised mast drives the hull forward
// through the sail aero model. Zero wind contributes no force. The starter rig
// counts as a mast, so the starter hull (yaw 0, forward +x) sails.

// Sail for 4 seconds with the engines off at yaw 0 and return the forward speed
// (vel.x, since forward is +x at yaw 0). Deterministic: fixed wind, no input.
function forwardSpeed(windX, windZ) {
  const state = createState();
  // Wind is a 3D vector with Y up; the horizontal breeze lives in X and Z.
  state.ship.wind.set(windX, 0, windZ);
  toggleHelm(state);
  for (let i = 0; i < 240; i++) step(state, { thrust: 0 });
  return state.ship.vel.x;
}

test("no wind contributes no sail force", () => {
  // The default state has zero wind; the hull does not drift.
  assert.equal(forwardSpeed(0, 0), 0);
});

test("a quarter wind drives the hull forward with the engines off", () => {
  // Wind off the forward quarter: the sail produces real forward speed.
  assert.ok(forwardSpeed(-6 / Math.SQRT2, 6 / Math.SQRT2) > 0.05);
});

test("head-to-wind gives about no useful thrust", () => {
  // Wind straight on the bow: lift and drag both vanish, no forward thrust.
  assert.ok(Math.abs(forwardSpeed(-6, 0)) < 0.02);
});

test("a quarter reach drives harder than head-to-wind or a dead beam", () => {
  const quarter = forwardSpeed(-6 / Math.SQRT2, 6 / Math.SQRT2);
  const head = forwardSpeed(-6, 0);
  const beam = forwardSpeed(0, 6);
  assert.ok(quarter > head);
  assert.ok(quarter > beam);
});

test("the sail force is deterministic for a fixed wind", () => {
  assert.equal(
    forwardSpeed(-6 / Math.SQRT2, 6 / Math.SQRT2),
    forwardSpeed(-6 / Math.SQRT2, 6 / Math.SQRT2),
  );
});
