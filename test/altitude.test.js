import assert from "node:assert/strict";
import test from "node:test";
import { cell, piece } from "../src/hull.js";
import { createState, step, toggleHelm } from "../src/sim.js";

// Round 9 Step 2: target-altitude trim. The pilot sets ship.altitudeTarget and
// the ship seeks it, clamped to the hover range and to available lift. Default
// (no target) keeps today's lift-input behaviour. Deterministic.

function trim(target, extra) {
  const s = createState();
  if (extra) s.ship.parts[cell(extra[1], extra[2])] = piece(extra[0], extra[1], extra[2]);
  s.ship.altitudeTarget = target;
  toggleHelm(s);
  for (let i = 0; i < 220; i++) step(s, { thrust: 0 });
  return s.ship.altitude;
}

test("a target within available lift is sought", () => {
  assert.ok(Math.abs(trim(5) - 5) < 1e-9); // hover system holds any set altitude
  assert.ok(Math.abs(trim(6, ["lift", 0, 2]) - 6) < 1e-9); // lift pod within limit
});

test("a target beyond available lift is clamped (cannot climb)", () => {
  // Starter plus one light lift pod is overloaded, so it cannot be trimmed up.
  const reached = trim(10, ["liftLight", 0, 2]);
  assert.ok(reached < 1); // never climbs toward the unreachable target
});

test("with no target set the lift input behaves as before", () => {
  const s = createState();
  toggleHelm(s);
  assert.equal(s.ship.altitudeTarget, null);
  for (let i = 0; i < 120; i++) step(s, { lift: 1 });
  assert.ok(s.ship.altitude > 1); // manual lift still climbs
});
