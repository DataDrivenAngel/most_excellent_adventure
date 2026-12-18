import { DEBRIS_CAP } from "../../src/debris.js";
import { example, lookout, pieces } from "../../src/hull.js";
import { damage, repairPart, starter } from "../../src/parts.js";
import {
  attach,
  climbLadder,
  createState,
  grabLedge,
  hooks,
  install,
  moor,
  reefSail,
  step,
  toggleHelm,
  trimSail,
  unmoor,
} from "../../src/sim.js";
import { Vector3 } from "../../vendor/three.core.min.js";
import { assertPlainState, notPlain } from "./plain-data.js";

// Shared by the seeded-play-*.test.js files. It sits in a dot folder because
// `node --test` with no arguments loads every .js file under test/ except
// those in dot-named paths.

const TICKS = 2000;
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
  // A burst: every part takes a hard hit at once, so the debris can fill its cap.
  else if (r < 0.099)
    for (const part of Object.keys(s.ship.parts)) damage(s.ship.parts, { part, speed: 1000 });
  // The trim and reef keys, a step that is not finite included.
  else if (r < 0.104) trimSail(s, rand() < 0.2 ? Number.NaN : rand() * 0.6 - 0.3);
  else if (r < 0.106) reefSail(s);
}

export function play(seed, hull, ticks = TICKS) {
  const rand = prng(seed);
  const s = createState();
  install(s, HULLS[hull](), true);
  let command = {};
  let peak = 0;
  let founders = 0;
  let recoveries = 0;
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
    const next = s.ship.debrisNextId;
    const wreck = s.ship.foundered;
    step(s, { ...command, jump: rand() < 0.03 });
    if (!wreck && s.ship.foundered) founders++;
    if (wreck && !s.ship.foundered) recoveries++;
    const bad = notPlain(s) ?? badHealth(s.ship.parts);
    if (bad) return { error: `tick ${tick}: ${bad}` };
    const { debris, debrisNextId } = s.ship;
    if (debris.length > DEBRIS_CAP) return { error: `tick ${tick}: debris over the cap` };
    if (debrisNextId > next && debris.at(-1)?.id !== debrisNextId - 1)
      return { error: `tick ${tick}: the newest body was dropped` };
    peak = Math.max(peak, debris.length);
    if (tick % 500 === 0) assertPlainState(s, `tick ${tick}`);
  }
  assertPlainState(s, "end");
  return { final: JSON.stringify(s), peak, founders, recoveries };
}
