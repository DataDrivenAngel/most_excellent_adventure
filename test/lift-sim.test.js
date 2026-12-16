import assert from "node:assert/strict";
import test from "node:test";
import { cell, piece } from "../src/hull.js";
import { starter } from "../src/parts.js";
import { createState, step, toggleHelm } from "../src/sim.js";

// Step 2 wiring: with lift pods installed, vertical motion depends on installed
// lift capacity vs weight. With no pods the ship keeps its original hover model.

// Pilot the ship for 3 seconds at a fixed lift input and return its final height.
function pilot(parts, lift, startAlt = 0) {
  const state = createState();
  if (parts) state.ship.parts = parts;
  state.ship.altitude = startAlt;
  state.ship.pos.y = startAlt;
  toggleHelm(state);
  for (let i = 0; i < 180; i++) step(state, { lift });
  return state.ship.pos.y;
}

// Starter (~1000 kg, ~9810 N) plus one strong pod (14000 N): capacity beats weight.
function liftedHull() {
  const parts = starter();
  parts[cell(0, 2)] = piece("lift", 0, 2);
  return parts;
}

// Starter plus one light pod (8000 N): capacity falls short of the weight.
function overloadedHull() {
  const parts = starter();
  parts[cell(0, 2)] = piece("liftLight", 0, 2);
  return parts;
}

test("lift pods that beat the weight climb on command", () => {
  assert.ok(pilot(liftedHull(), 1, 0) > 1);
});

test("lift pods that beat the weight hold altitude with no input", () => {
  assert.ok(Math.abs(pilot(liftedHull(), 0, 6) - 6) < 1);
});

test("an overloaded hull descends even at full lift input", () => {
  assert.ok(pilot(overloadedHull(), 1, 6) < 5);
});

test("the starter has no lift pods and keeps the original climb", () => {
  // No pods: the original hover model still answers the lift input.
  assert.ok(pilot(null, 1, 0) > 1);
});
