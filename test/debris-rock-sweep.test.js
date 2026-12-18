import assert from "node:assert/strict";
import test from "node:test";
import { spawnDebris, stepDebris } from "../src/debris.js";
import { DT } from "../src/sim.js";
import { ceilingAt, groundAt, islands } from "../src/terrain.js";

// Debris launched at the islands from outside the rock, by debris.js directly:
// no body ever ends a tick inside an island. A seeded PRNG only. Set
// SKYLARK_FULL_SOAK=1 to sweep 4,000 launches instead of 2,000.

const FULL = process.env.SKYLARK_FULL_SOAK === "1";
const ROCK_LAUNCHES = FULL ? 4000 : 2000;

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

const inRock = (b) => {
  const g = groundAt(b.x, b.z);
  if (g === null || b.y >= g) return false;
  const c = ceilingAt(b.x, b.z);
  return c !== null && b.y > c;
};

test("a body launched outside rock never ends a tick inside it", () => {
  const rand = prng(99);
  const failures = [];
  let landed = 0;
  for (let n = 0; n < ROCK_LAUNCHES && failures.length < 5; n++) {
    const land = islands[Math.floor(rand() * islands.length)];
    const a = rand() * Math.PI * 2;
    const r = land.r * (0.6 + rand() * 0.8);
    const ship = { debris: [], debrisNextId: 0 };
    const pos = {
      x: land.x + r * Math.cos(a),
      y: land.y - land.r * rand() + 6 * rand(),
      z: land.z + r * Math.sin(a),
    };
    if (inRock(pos)) continue;
    const speed = 2 + rand() * 40;
    const toward = a + Math.PI + (rand() - 0.5);
    const vel = { x: speed * Math.cos(toward), y: rand() * 16 - 8, z: speed * Math.sin(toward) };
    const b = spawnDebris(ship, "tile", pos, vel);
    for (let tick = 1; tick <= 400 && ship.debris.length; tick++) {
      const before = { ...b };
      stepDebris(ship, DT);
      if (!ship.debris.length) break;
      if (inRock(b) && !inRock(before)) {
        failures.push(
          `launch ${n} tick ${tick}: ${JSON.stringify(before)} -> ${JSON.stringify(b)}`,
        );
        break;
      }
      if (b.resting) {
        landed++;
        break;
      }
    }
  }
  assert.ok(landed > 100, `fixture: ${landed} bodies landed`);
  assert.deepEqual(failures, []);
});
