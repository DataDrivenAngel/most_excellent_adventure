import assert from "node:assert/strict";
import test from "node:test";
import { cell, piece } from "../src/hull.js";
import { createState, step, toggleHelm } from "../src/sim.js";

// Round 8 Step 1: a fin resists leeway, and rudder authority scales with
// apparent airflow. Both are opt-in/airflow-driven; a finless hull at the
// flight trials' airspeeds is unchanged (the pre-existing suites prove that).

// Final sideways speed (vel.z, pure leeway at yaw 0) after sailing a beam wind
// for 4 s with engines off, with and without a fin fitted. Deterministic.
function leeway(withFin) {
  const s = createState();
  s.ship.wind.set(0, 0, 6); // pure crosswind -> leeway in +z
  if (withFin) s.ship.parts[cell(0, 2)] = piece("fin", 0, 2);
  toggleHelm(s);
  for (let i = 0; i < 240; i++) step(s, { thrust: 0 });
  return Math.abs(s.ship.vel.z);
}

test("a fin cuts the sideways drift under sail", () => {
  const bare = leeway(false);
  const finned = leeway(true);
  assert.ok(bare > 0.03); // there is real leeway to resist
  assert.ok(finned < bare); // the fin bleeds it off
  assert.ok(finned < bare * 0.75); // and by a clear margin
});

// Turn rate produced by one tick of full helm at a given airspeed (wind zero, so
// airflow equals the ship's speed). Thrust is off so the tick isolates the
// rudder response from the stored velocity.
function turnFor(speed) {
  const s = createState();
  s.ship.vel.set(speed, 0, 0);
  toggleHelm(s);
  step(s, { steer: 1, thrust: 0 });
  return Math.abs(s.ship.turn);
}

test("rudder authority is greater at high airspeed than near-stationary", () => {
  assert.ok(turnFor(10) > turnFor(0.2));
});

test("rudder authority saturates, and is deterministic", () => {
  assert.equal(turnFor(10), turnFor(5)); // both above the full-authority airspeed
  assert.equal(turnFor(0.2), turnFor(0.2)); // repeatable
});
