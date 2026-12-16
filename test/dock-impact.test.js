import assert from "node:assert/strict";
import test from "node:test";
import { createState, moor } from "../src/sim.js";
import { docks } from "../src/terrain.js";

// Round 10 Step 1: a dock impact is attributed to the struck part, like an
// island strike. It fires when a ship comes in to berth too fast (a hard
// arrival): moor() refuses and damages the part nearest the dock. Deterministic.

const dock = docks[0];

test("coming into a dock too fast damages the struck part and refuses the moor", () => {
  const s = createState();
  s.ship.pos.set(dock.x, dock.y, dock.z);
  s.ship.vel.set(8, 0, 0); // well over the mooring speed limit
  const before = s.ship.parts.hull.health;
  assert.equal(moor(s), false); // too fast to berth
  assert.equal(s.ship.moored, null); // did not moor
  assert.ok(s.ship.parts.hull.health < before); // the struck part took damage
});

test("no dock in reach means no damage", () => {
  const s = createState();
  s.ship.pos.set(100, 0, 100); // far from every dock
  s.ship.vel.set(8, 0, 0);
  const health = Object.fromEntries(Object.entries(s.ship.parts).map(([k, p]) => [k, p.health]));
  assert.equal(moor(s), false);
  for (const [k, p] of Object.entries(s.ship.parts)) assert.equal(p.health, health[k]);
});

test("a slow, clean berth takes no damage", () => {
  const s = createState();
  s.ship.pos.set(dock.x, dock.y, dock.z);
  s.ship.vel.set(0, 0, 0);
  assert.equal(moor(s), true); // berths cleanly
  assert.equal(s.ship.parts.hull.health, 100); // undamaged
});
