import assert from "node:assert/strict";
import test from "node:test";
import { cell, example, piece } from "../src/hull.js";
import { starter, stats } from "../src/parts.js";
import { createState, install, step, toggleHelm } from "../src/sim.js";

const speedGap = (a, b) => Math.hypot(a.vx - b.vx, a.vy - b.vy, a.vz - b.vz);

// Round 8 Step 2: a broken section detaches. When a placed piece reaches health
// 0 it leaves the hull as a free body inheriting the hull's velocity at its
// location, drops out of stats, and becomes a plain body on ship.debris. A hull
// with nothing broken is unchanged. Deterministic.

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
  assert.ok(speedGap(ship.debris[0], ship.debris[1]) > 1e-6);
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
  const { x: vx, y: vy, z: vz } = ship.vel;
  assert.ok(speedGap(ship.debris[0], { vx, vy, vz }) < 1e-9);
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

// Audit finding 5: a detached piece must keep moving as free debris. It falls
// under gravity, leaves the list once it drops below the world, and is stored as
// plain data. The starter ship hovers at the origin, clear of every island, so
// the piece shed here falls through open sky.
function shed() {
  const s = createState();
  install(s, example(false), true);
  s.ship.parts[cell(3, 1)].health = 0;
  step(s);
  return s;
}

test("detached debris falls over the following ticks", () => {
  const s = shed();
  const launch = s.ship.debris[0].y;
  for (let i = 0; i < 60; i++) step(s);
  const body = s.ship.debris[0];
  // One second of free fall drops about 11 m; the hull itself only bobs.
  assert.ok(body.y < launch - 10, `debris did not fall: ${JSON.stringify(body)}`);
});

test("debris that falls below the world is removed", () => {
  const s = shed();
  for (let i = 0; i < 600; i++) step(s);
  assert.equal(s.ship.debris.length, 0);
});

test("debris state is plain serializable data", () => {
  const s = shed();
  for (let i = 0; i < 5; i++) step(s);
  assert.deepEqual(JSON.parse(JSON.stringify(s.ship.debris)), s.ship.debris);
});

test("installing a hull clears debris and restarts the id counter", () => {
  const s = shed();
  install(s, example(false), true);
  assert.deepEqual(s.ship.debris, []);
  s.ship.parts[cell(3, 1)].health = 0;
  step(s);
  assert.equal(s.ship.debris[0].id, 0);
});

// Any placed part whose health is not a positive number counts as broken, so a
// corrupt (NaN or missing) health cannot keep a part fitted forever. The starter
// hull is used because its stats never read a placed part's health.
test("a part with zero, negative, NaN or missing health detaches", () => {
  for (const health of [0, -5, Number.NaN, undefined]) {
    const s = createState();
    const parts = starter();
    parts[cell(0, 2)] = { ...piece("lift", 0, 2), health };
    s.ship.parts = parts;
    step(s, {});
    assert.equal(s.ship.parts[cell(0, 2)], undefined, `health ${health} stayed fitted`);
    assert.equal(s.ship.debris.length, 1);
    const b = s.ship.debris[0];
    assert.equal(b.type, "lift");
    assert.ok([b.x, b.y, b.z, b.vx, b.vy, b.vz].every(Number.isFinite));
  }
});

// The root part (id "hull") is the hull's identity: custom() reads it every
// tick, so it never detaches, whatever its health.
function brokenRoot(health) {
  const s = createState();
  install(s, example(false), true);
  s.ship.parts.hull.health = health;
  step(s, {});
  step(s, {});
  return s;
}
const finite = (s) =>
  [s.ship.pos, s.ship.vel, s.player.pos, s.player.vel].every((v) =>
    [v.x, v.y, v.z].every(Number.isFinite),
  );

// A broken root founders the ship (see founder.test.js) instead of detaching.
test("a broken root keel stays fitted and the ship founders", () => {
  for (const health of [0, -5]) {
    const s = brokenRoot(health);
    assert.equal(s.ship.parts.hull.health, health);
    assert.equal(s.ship.debris.length, 0, "no debris body for the root");
    assert.equal(s.ship.debrisNextId, 0);
    assert.ok(s.ship.foundered, "the ship founders");
    toggleHelm(s);
    assert.equal(s.piloting, false, "a foundered ship cannot be taken to the helm");
    for (let i = 0; i < 600; i++) step(s, { thrust: 1, steer: 0.2 });
    assert.equal(s.ship.parts.hull.type, "keel");
    assert.ok(finite(s), `state not finite with root health ${health}`);
  }
});

function rootAndTiles() {
  const s = createState();
  install(s, example(false), true);
  const tiles = [cell(3, 1), cell(-1, -1), cell(0, 1), cell(2, -1)];
  for (const id of ["hull", ...tiles]) s.ship.parts[id].health = 0;
  step(s, {});
  return { s, tiles };
}

test("with the root and several tiles broken only the tiles detach, in id order", () => {
  const { s, tiles } = rootAndTiles();
  assert.equal(s.ship.parts.hull.health, 0);
  for (const id of tiles) assert.equal(s.ship.parts[id], undefined);
  // Ids follow sorted part-ID order; each tile's x reads back its deck cell.
  const order = [...tiles].sort();
  assert.deepEqual(
    s.ship.debris.map((b) => b.id),
    [0, 1, 2, 3],
  );
  const expectedX = order.map((id) => Number(id.split("_")[0].slice(1)));
  assert.deepEqual(
    s.ship.debris.map((b) => Math.round(b.x)),
    expectedX,
  );
});

test("runs with a broken root are deterministic", () => {
  const run = () => {
    const { s } = rootAndTiles();
    toggleHelm(s);
    const frames = [];
    for (let i = 0; i < 300; i++) {
      step(s, { thrust: 1, steer: -0.3 });
      frames.push(JSON.stringify(s));
    }
    return frames;
  };
  assert.deepEqual(run(), run());
});
