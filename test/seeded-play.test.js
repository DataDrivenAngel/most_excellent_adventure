import assert from "node:assert/strict";
import test from "node:test";
import { DEBRIS_CAP } from "../src/debris.js";
import { example, lookout, pieces } from "../src/hull.js";
import { damage, repairPart, starter } from "../src/parts.js";
import {
  attach,
  climbLadder,
  createState,
  grabLedge,
  hooks,
  install,
  moor,
  step,
  toggleHelm,
  unmoor,
} from "../src/sim.js";
import { Vector3 } from "../vendor/three.core.min.js";

// Seeded play on every hull preset: walking, piloting, grappling, mooring,
// refits, raw hold writes and part damage. After every tick every number in
// state is finite, every part's health is in [0, 100] and debris stays within
// its cap; the end state is JSON-clean. Two runs with one seed are identical.
// Kept short for the suite: 4 hulls x 1 seed x 2000 ticks, plus the repeat run.
// Set SKYLARK_FULL_SOAK=1 to play seeds 1, 2 and 3 on every hull.

const FULL = process.env.SKYLARK_FULL_SOAK === "1";
const TICKS = 2000;
const SEEDS = FULL ? [1, 2, 3] : [1];
const HULLS = { starter, skiff: () => example(false), raft: () => example(true), lookout };

// mulberry32: tiny deterministic PRNG returning floats in [0, 1).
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

// First non-finite or undefined value reachable from `value`, as a path, or null.
function nonFinite(value, path = "state", seen = new Set()) {
  if (typeof value === "number") return Number.isFinite(value) ? null : `${path}=${value}`;
  if (value === undefined) return `${path} is undefined`;
  if (!value || typeof value !== "object" || seen.has(value)) return null;
  seen.add(value);
  for (const [k, v] of Object.entries(value)) {
    const bad = nonFinite(v, `${path}.${k}`, seen);
    if (bad) return bad;
  }
  return null;
}

function badHealth(parts) {
  for (const [id, p] of Object.entries(parts)) {
    if (!(p.health >= 0 && p.health <= 100)) return `${id}.health=${p.health}`;
  }
  return null;
}

function act(s, rand, hull) {
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const r = rand();
  if (r < 0.01) toggleHelm(s);
  else if (r < 0.02) attach(s, Math.floor(rand() * hooks.length));
  else if (r < 0.025) {
    const ids = pieces(s.ship.parts).map(([id]) => id);
    if (ids.length) attach(s, { local: new Vector3(0, 0, 0), part: pick(ids) });
  } else if (r < 0.03) s.player.rope = null;
  else if (r < 0.035) moor(s);
  else if (r < 0.04) unmoor(s);
  else if (r < 0.07)
    damage(s.ship.parts, { part: pick(Object.keys(s.ship.parts)), speed: 3 + rand() * 30 });
  else if (r < 0.075) repairPart(s.ship.parts, pick(Object.keys(s.ship.parts)));
  else if (r < 0.08) s.ship.altitudeTarget = rand() < 0.3 ? null : rand() * 30 - 15;
  else if (r < 0.085) climbLadder(s);
  else if (r < 0.09) grabLedge(s);
  else if (r < 0.095) install(s, HULLS[hull](), rand() < 0.5);
  else if (r < 0.097) s.ship.wind.set(rand() * 16 - 8, 0, rand() * 16 - 8);
}

function play(seed, hull, ticks = TICKS) {
  const rand = prng(seed);
  const s = createState();
  install(s, HULLS[hull](), true);
  let command = {};
  for (let tick = 1; tick <= ticks; tick++) {
    if (tick % 30 === 1 || rand() < 0.02)
      command = {
        x: rand() * 2 - 1,
        z: rand() * 2 - 1,
        thrust: rand() * 2 - 1,
        steer: rand() * 2 - 1,
        lift: rand() * 2 - 1,
        reel: rand() * 2 - 1,
      };
    act(s, rand, hull);
    step(s, { ...command, jump: rand() < 0.03 });
    const bad = nonFinite(s) ?? badHealth(s.ship.parts);
    if (bad) return { error: `tick ${tick}: ${bad}` };
    if (s.ship.debris.length > DEBRIS_CAP) return { error: `tick ${tick}: debris over the cap` };
  }
  const json = JSON.stringify(s);
  if (JSON.stringify(JSON.parse(json)) !== json) return { error: "state is not JSON-clean" };
  return { final: json };
}

for (const hull of Object.keys(HULLS)) {
  test(`seeded play on the ${hull} keeps state finite, healthy, bounded and repeatable`, () => {
    for (const seed of SEEDS) {
      const a = play(seed, hull);
      assert.equal(a.error, undefined, `seed ${seed}: ${a.error}`);
      if (seed === SEEDS[0]) assert.equal(play(seed, hull).final, a.final, `seed ${seed} diverged`);
    }
  });
}
