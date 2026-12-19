import assert from "node:assert/strict";
import test from "node:test";
import { WIND } from "../src/aero.js";
import { createState, moor, step } from "../src/sim.js";

// The game runs a steady ambient wind so the sail is live (the windsock reads
// it). With nobody at the helm that wind fills the sail and pushes the ship, so
// game.js berths the starter at the home dock on spawn and on reset. These tests
// lock the mechanism: an unpiloted ship drifts, a moored one holds station. The
// existing golden traces all start with zero wind, so none of them caught this.

const FIVE_MINUTES = 60 * 60 * 5; // ticks at DT = 1/60 s

function driftUnderWind(ticks, berth) {
  const s = createState();
  s.ship.wind.set(WIND.x, 0, WIND.z);
  if (berth) assert.ok(moor(s), "moor() should succeed at the spawn berth");
  const { x, z } = s.ship.pos;
  for (let i = 0; i < ticks; i++) step(s, {});
  return Math.hypot(s.ship.pos.x - x, s.ship.pos.z - z);
}

test("an unpiloted starter drifts under the ambient wind (why mooring matters)", () => {
  const drift = driftUnderWind(FIVE_MINUTES, false);
  assert.ok(drift > 10, `expected a large unpiloted drift, got ${drift.toFixed(1)} m`);
});

test("a starter moored at the home dock holds station under the ambient wind", () => {
  const drift = driftUnderWind(FIVE_MINUTES, true);
  assert.ok(drift < 1e-6, `a moored ship must not drift, got ${drift} m`);
});
