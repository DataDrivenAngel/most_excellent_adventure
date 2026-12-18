import assert from "node:assert/strict";
import test from "node:test";
import {
  DEBRIS_CAP,
  DEBRIS_KILL_Y,
  DEBRIS_LIFETIME,
  spawnDebris,
  stepDebris,
} from "../src/debris.js";
import { cell, example, piece, pieces } from "../src/hull.js";
import { createState, DT, install, step } from "../src/sim.js";
import { groundAt, islands } from "../src/terrain.js";
import { Vector3 } from "../vendor/three.core.min.js";

// Debris through long runs, fast ships, refits and JSON restores. Debris is
// made the way the game makes it: a part's health reaches 0 and the next step
// sheds it. The bodies-only JSON copy drives debris.js directly, to reach the
// lifetime cheaply. The rock sweep is in debris-rock-sweep.test.js and the HUD
// label in debris-hud-label.test.js, so node runs them in parallel. Fixed
// inputs and a seeded PRNG only. Set SKYLARK_FULL_SOAK=1 to run the whole-state
// JSON copy through the 20 s body lifetime instead of 2 s past the copy.

const FULL = process.env.SKYLARK_FULL_SOAK === "1";
const COPY_TICKS = FULL ? 1300 : 120;
const OPEN_AIR = [0, 0, -20];

function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Placed pieces that can break without taking the hull down with them.
const breakable = (parts) =>
  pieces(parts)
    .filter(([id, p]) => id !== "hull" && p.type !== "helm" && p.type !== "sail")
    .map(([id]) => id)
    .sort();

function customAt(at = OPEN_AIR, wide = true) {
  const s = createState();
  install(s, example(wide), true);
  s.ship.pos.set(...at);
  return s;
}

test("over a long run, ids stay unique and ascending and never return after eviction", () => {
  const rand = prng(7);
  const s = customAt([0, 0, -20], true);
  s.ship.vel.set(4, 0, 1);
  s.ship.turn = 0.4;
  const seen = new Set();
  let lastMax = -1;
  let shed = 0;
  let refill = null;
  for (let tick = 1; tick <= 6000; tick++) {
    if (rand() < 0.15) {
      const ids = breakable(s.ship.parts);
      const id = ids[Math.floor(rand() * ids.length)];
      const p = s.ship.parts[id];
      p.health = 0;
      shed++;
      // Put a fresh piece back after the step so the hull never runs out of parts.
      refill = { id, p: piece(p.type, p.x, p.z, p.y, p.rotation) };
    }
    step(s);
    if (refill && !s.ship.parts[refill.id]) {
      s.ship.parts[refill.id] = refill.p;
      refill = null;
    }
    const d = s.ship.debris;
    assert.ok(d.length <= DEBRIS_CAP, `tick ${tick}: ${d.length} bodies`);
    for (let i = 0; i < d.length; i++) {
      const b = d[i];
      if (i) assert.ok(b.id > d[i - 1].id, `tick ${tick}: order`);
      if (b.id > lastMax) {
        assert.ok(!seen.has(b.id), `tick ${tick}: id ${b.id} reused`);
        seen.add(b.id);
        lastMax = b.id;
      } else assert.ok(seen.has(b.id), `tick ${tick}: id ${b.id} appeared out of order`);
      assert.ok(b.age < DEBRIS_LIFETIME, `tick ${tick}: body ${b.id} age ${b.age}`);
      assert.ok(b.y >= DEBRIS_KILL_Y, `tick ${tick}: body ${b.id} below the kill plane`);
    }
  }
  assert.ok(shed > 600, `fixture: shed ${shed}`);
  assert.equal(seen.size, shed, "every shed part became exactly one body");
});

test("a body keeps the horizontal velocity of its spot on a moving, yawing ship", () => {
  const s = customAt([0, 0, -20], false);
  s.ship.vel.set(6, 0.5, -3);
  s.ship.turn = 0.8;
  s.ship.yaw = 1.1;
  s.ship.parts[cell(3, 1)].health = 0;
  s.ship.parts[cell(3, -1)].health = 0;
  step(s);
  const [a, b] = s.ship.debris;
  assert.ok(
    Math.hypot(a.vx - b.vx, a.vz - b.vz) > 0.5,
    "the turn gives each spot its own velocity",
  );
  const start = s.ship.debris.map((d) => ({ ...d }));
  for (let i = 0; i < 40; i++) step(s);
  for (const [i, d] of s.ship.debris.entries()) {
    assert.equal(d.vx, start[i].vx);
    assert.equal(d.vz, start[i].vz);
    assert.ok(Math.abs(d.x - (start[i].x + 40 * start[i].vx * DT)) < 1e-9);
    assert.ok(Math.abs(d.z - (start[i].z + 40 * start[i].vz * DT)) < 1e-9);
  }
});

test("extreme ship speed never puts a non-finite body in state", () => {
  for (const vel of [
    [1e5, 0, -1e5],
    [0, -1e6, 0],
    [0, 1e6, 0],
  ]) {
    const s = customAt();
    s.ship.vel.set(...vel);
    s.ship.parts[breakable(s.ship.parts)[0]].health = 0;
    for (let i = 0; i < 300; i++) {
      step(s);
      for (const d of s.ship.debris)
        for (const k of ["x", "y", "z", "vx", "vy", "vz", "age"])
          assert.ok(Number.isFinite(d[k]), `vel ${vel} tick ${i}: ${k}=${d[k]}`);
    }
  }
});

// A whole-state copy through JSON; only the three.js vectors are rebuilt.
function roundTrip(s) {
  const c = JSON.parse(JSON.stringify(s));
  for (const k of ["pos", "vel", "wind"]) c.ship[k] = new Vector3().copy(c.ship[k]);
  for (const k of ["pos", "vel", "run"]) c.player[k] = new Vector3().copy(c.player[k]);
  return c;
}

test("a JSON copy of the state with bodies mid-fall and at rest continues bit-identically", () => {
  const land = islands[3];
  const a = customAt([land.x, groundAt(land.x, land.z) + 4, land.z]);
  a.ship.vel.set(3, 0, 1);
  for (const id of breakable(a.ship.parts).slice(0, 12)) a.ship.parts[id].health = 0;
  for (let i = 0; i < 25; i++) step(a);
  const states = new Set(a.ship.debris.map((d) => d.resting));
  assert.ok(states.has(false), "fixture: some bodies still falling");
  const b = roundTrip(a);
  let rested = false;
  for (let i = 0; i < COPY_TICKS; i++) {
    step(a);
    step(b);
    assert.equal(JSON.stringify(b.ship.debris), JSON.stringify(a.ship.debris), `tick ${i}`);
    rested ||= a.ship.debris.some((d) => d.resting);
  }
  assert.ok(rested, "fixture: bodies came to rest after the copy");
  assert.equal(JSON.stringify(b), JSON.stringify(a));
});

// The cheap half of the copy rule, run by debris.js alone past the lifetime, so
// the default run also restores bodies that rest and then expire.
test("a JSON copy of bodies alone continues bit-identically until they expire", () => {
  const rand = prng(5);
  const land = islands[3];
  const a = { debris: [], debrisNextId: 0 };
  for (let i = 0; i < 12; i++) {
    const x = land.x + rand() * 4 - 2;
    const z = land.z + rand() * 4 - 2;
    const pos = { x, y: groundAt(x, z) + 1 + rand() * 4, z };
    spawnDebris(a, "tile", pos, { x: rand() * 6 - 3, y: rand() * 4, z: rand() * 6 - 3 });
  }
  for (let i = 0; i < 25; i++) stepDebris(a, DT);
  assert.ok(
    a.debris.some((d) => !d.resting),
    "fixture: some bodies still falling",
  );
  const b = JSON.parse(JSON.stringify(a));
  let rested = false;
  for (let i = 0; i < DEBRIS_LIFETIME; i++) {
    stepDebris(a, DT);
    stepDebris(b, DT);
    assert.equal(JSON.stringify(b), JSON.stringify(a), `tick ${i}`);
    rested ||= a.debris.some((d) => d.resting);
  }
  assert.ok(rested, "fixture: bodies came to rest after the copy");
  assert.equal(a.debris.length, 0, "fixture: every body expired");
});

test("debris ids stay unique across refits while bodies are still falling", () => {
  // A renderer keyed by id must never see one id name two bodies.
  const s = customAt();
  const seen = [];
  for (let refit = 0; refit < 4; refit++) {
    if (refit > 0) {
      install(s, example(true), false);
      s.ship.pos.set(...OPEN_AIR);
    }
    s.ship.parts[breakable(s.ship.parts)[0]].health = 0;
    step(s);
    assert.ok(s.ship.debris.length > 0, `fixture: refit ${refit} shed a body`);
    for (const { id } of s.ship.debris) if (!seen.includes(id)) seen.push(id);
  }
  assert.deepEqual(
    seen,
    [...new Set(seen)].sort((a, b) => a - b),
  );
  assert.equal(seen.length, 4, `ids ${seen}`);
});
