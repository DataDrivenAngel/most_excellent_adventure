import assert from "node:assert/strict";
import test from "node:test";
import { cell, example } from "../src/hull.js";
import { stats } from "../src/parts.js";
import { createState, install, step } from "../src/sim.js";

// Round 8 Step 2: a broken section detaches. When a placed piece reaches health
// 0 it leaves the hull as a free body inheriting the hull's velocity at its
// location, drops out of stats, and is recorded on ship.debris. A hull with
// nothing broken is unchanged. Deterministic.

test("a broken piece detaches, inherits the local velocity, and leaves stats", () => {
  const s = createState();
  install(s, example(false), true);
  const ship = s.ship;
  ship.vel.set(2, 0, 0);
  ship.turn = 0.5; // rotating, so velocity varies with location
  const beforeMass = stats(ship.parts).mass;

  // Break two mirrored tiles.
  ship.parts[cell(0, 1)].health = 0;
  ship.parts[cell(0, -1)].health = 0;
  step(s);

  assert.equal(ship.parts[cell(0, 1)], undefined); // gone from the hull
  assert.equal(ship.parts[cell(0, -1)], undefined);
  assert.equal(ship.debris.length, 2); // shed as free bodies
  assert.ok(stats(ship.parts).mass < beforeMass); // no longer in the ship's mass
  // Inherited velocity is taken at each piece's location, so the mirrored pieces
  // (opposite sides of a turning hull) carry different velocities.
  assert.ok(ship.debris[0].vel.distanceTo(ship.debris[1].vel) > 1e-6);
});

test("a detached body inherits the ship velocity exactly when not rotating", () => {
  const s = createState();
  install(s, example(false), true);
  const ship = s.ship;
  ship.vel.set(3, 1, -2);
  ship.turn = 0;
  ship.rollRate = 0;
  ship.parts[cell(0, 1)].health = 0;
  step(s);
  // With no rotation the velocity at any point is the ship's own velocity.
  assert.equal(ship.debris.length, 1);
  assert.ok(ship.debris[0].vel.distanceTo(ship.vel) < 1e-9);
});

test("a healthy hull sheds nothing and keeps all its parts", () => {
  const s = createState();
  install(s, example(false), true);
  const ship = s.ship;
  const keys = Object.keys(ship.parts).sort();
  for (let i = 0; i < 30; i++) step(s);
  assert.equal(ship.debris.length, 0);
  assert.deepEqual(Object.keys(ship.parts).sort(), keys);
});
