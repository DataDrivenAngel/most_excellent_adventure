import assert from "node:assert/strict";
import test from "node:test";
import { cell, example, piece } from "../src/hull.js";
import { createState, install, step, toggleHelm } from "../src/sim.js";

// Round 9 Step 1: energy systems. A power store makes engines draw charge and go
// dead when empty; a generator burns fuel to recharge the store. A hull with no
// store keeps unlimited engines, exactly as today. Deterministic.

function withParts(extra) {
  const parts = example(false);
  for (const [type, x, z] of extra) parts[cell(x, z)] = piece(type, x, z);
  const s = createState();
  install(s, parts, true);
  toggleHelm(s);
  return s;
}

test("a power store drains under thrust and the engines die when it empties", () => {
  const s = withParts([["power", 0, 2]]);
  assert.equal(s.ship.maxPower, 1000); // store capacity exposed
  s.ship.power = 60; // start low so it empties quickly
  let emptiedAt = -1;
  for (let i = 0; i < 120 && emptiedAt < 0; i++) {
    step(s, { thrust: 1 });
    if (s.ship.power === 0) emptiedAt = i;
  }
  assert.ok(emptiedAt >= 0); // the store ran out under load
  const speedAtEmpty = Math.hypot(s.ship.vel.x, s.ship.vel.z);
  for (let i = 0; i < 40; i++) step(s, { thrust: 1 });
  // Dead engines make no thrust, so speed does not climb past the empty point.
  assert.ok(Math.hypot(s.ship.vel.x, s.ship.vel.z) <= speedAtEmpty);
});

test("a generator burns fuel to recharge the store", () => {
  const s = withParts([
    ["power", 0, 2],
    ["generator", 1, 2],
    ["fuel", 2, 2],
  ]);
  assert.equal(s.ship.maxFuel, 800);
  s.ship.power = 100; // below capacity so recharge has room
  const fuel0 = s.ship.fuel;
  for (let i = 0; i < 60; i++) step(s, { thrust: 0 });
  assert.ok(s.ship.power > 100); // store recharged
  assert.ok(s.ship.fuel < fuel0); // fuel was consumed
});

test("a hull with no power store has unlimited engines, unchanged", () => {
  const s = createState(); // starter, no energy parts
  toggleHelm(s);
  assert.equal(s.ship.maxPower, 0);
  for (let i = 0; i < 30; i++) step(s, { thrust: 1 });
  assert.equal(s.ship.power, 0); // never tracked
  assert.ok(s.ship.vel.x > 0); // engines drove the ship normally
});
