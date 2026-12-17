import assert from "node:assert/strict";
import test from "node:test";
import { createState, moor, step } from "../src/sim.js";
import { docks } from "../src/terrain.js";

// Round 10 Step 1: a dock impact is attributed to the struck part, like an
// island strike. It fires when a ship comes in to berth too fast (a hard
// arrival): moor() refuses and damages the part nearest the dock. Deterministic.

const dock = docks[0];

const totalHealth = (parts) => Object.values(parts).reduce((sum, p) => sum + p.health, 0);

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

// Damage belongs to a collision, not to a key press. Pressing moor again and
// again at speed inside the dock radius hits nothing new.
test("repeated too-fast moor presses cause no damage by themselves", () => {
  const s = createState();
  s.ship.pos.set(dock.x, dock.y, dock.z);
  s.ship.vel.set(8, 0, 0);
  const before = totalHealth(s.ship.parts);
  for (let i = 0; i < 10; i++) assert.equal(moor(s), false);
  assert.equal(totalHealth(s.ship.parts), before);
});

// A ship that rams straight through the dock with no key pressed must take the
// impact, once.
test("flying through a dock at speed with no key press damages exactly once", () => {
  const s = createState();
  s.ship.pos.set(dock.x - 14, dock.y, dock.z);
  s.ship.vel.set(14, 0, 0);
  let hits = 0;
  let health = totalHealth(s.ship.parts);
  for (let i = 0; i < 240; i++) {
    step(s);
    const now = totalHealth(s.ship.parts);
    if (now < health) hits++;
    health = now;
  }
  assert.equal(hits, 1);
});
