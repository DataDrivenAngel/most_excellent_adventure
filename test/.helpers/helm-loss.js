import assert from "node:assert/strict";
import { example, lookout, moduleOf, supported } from "../../src/hull.js";
import { createState, deckLocal, install, moor, step, toggleHelm, unmoor } from "../../src/sim.js";
import { ceilingAt, dockLanding, docks, groundAt, islands } from "../../src/terrain.js";

// Shared by the helm-loss-*.test.js files. It sits in a dot folder because
// `node --test` with no arguments loads every .js file under test/ except
// those in dot-named paths.

export const SURFACE = 0.05; // m: feet this close to a surface stand on it

export function standingOn(s) {
  const { player, ship } = s;
  const ground = groundAt(player.pos.x, player.pos.z);
  if (ground !== null && Math.abs(player.pos.y - ground) <= SURFACE) return "island";
  const local = deckLocal(ship, player.pos);
  for (const h of [0, 2]) {
    if (Math.abs(local.y - h) <= SURFACE && supported(ship.parts, local.x, local.z, h))
      return "deck";
  }
  return null;
}

// True when the point is in island rock: below the top and above the underside.
export function inRock({ x, y, z }) {
  const top = groundAt(x, z);
  const bottom = ceilingAt(x, z);
  return top !== null && bottom !== null && y < top - SURFACE && y > bottom + SURFACE;
}

export const finite = (v) => [v.x, v.y, v.z].every(Number.isFinite);
export const helmId = (parts) => Object.entries(parts).find(([, p]) => p.type === "helm")[0];

export const PRESETS = { skiff: () => example(false), raft: () => example(true), lookout };
export const PLACES = {
  "the home dock": null,
  "the far dock": (s) => s.ship.pos.set(docks[1].x - 2, 0, docks[1].z - 2),
  "open sky far from both docks": (s) => s.ship.pos.set(120, 0, -80),
  "above an island": (s) => s.ship.pos.set(43, 8, -22),
  "under an island": (s) => s.ship.pos.set(-6, -20, -53),
};
// The island a pilot lost near a dock must be set down on, and the spot on it:
// that dock's own landing, as the terrain module gives it.
export const LANDS_ON = { "the home dock": docks[0].island, "the far dock": docks[1].island };
export const LANDING = {
  "the home dock": dockLanding(docks[0]),
  "the far dock": dockLanding(docks[1]),
};
// m: the sim puts the pilot on the landing point itself; this only absorbs rounding.
export const LANDING_TOLERANCE = 0.01;

// True when (x, z) lies in the triangle seen from above, edges included.
function over([a, b, c], x, z) {
  const side = (p, q) => (q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x);
  const s = [side(a, b), side(b, c), side(c, a)];
  return !(s.some((v) => v < 0) && s.some((v) => v > 0));
}

// Index of the island whose top is under the point, or -1. The top is the
// island's own wedge faces, which terrain.js exports and groundAt reads.
export const islandAt = ({ x, z }) =>
  islands.findIndex((land) => land.wedges.some((faces) => faces.some((t) => over(t, x, z))));

// Fails unless the point is on the island of the dock at `place` and within
// LANDING_TOLERANCE of that dock's landing.
export function assertLanded(pos, place, label = place) {
  assert.equal(islandAt(pos), LANDS_ON[place], `${label}: landing island`);
  const { x, y, z } = LANDING[place];
  const off = Math.hypot(pos.x - x, pos.y - y, pos.z - z);
  assert.ok(off <= LANDING_TOLERANCE, `${label}: ${off.toFixed(2)} m from the dock's landing`);
}

export const MOTIONS = {
  idle: {},
  "at full thrust": { thrust: 1 },
  climbing: { lift: 1 },
};

export function lose(preset, place, input, cast) {
  const s = createState();
  install(s, PRESETS[preset](), true);
  PLACES[place]?.(s);
  s.ship.altitude = s.ship.pos.y;
  if (cast) assert.equal(moor(s), true, "fixture: moored at the dock");
  toggleHelm(s);
  assert.equal(s.piloting, true, "fixture: at the helm");
  if (cast) unmoor(s);
  for (let i = 0; i < 20; i++) step(s, input);
  if (input.thrust) s.ship.vel.set(12, 0, 5);
  s.ship.parts[helmId(s.ship.parts)].health = 0;
  step(s, input);
  assert.equal(moduleOf(s.ship.parts, "helm"), undefined, "fixture: the helm is gone");
  if (place in LANDS_ON) assertLanded(s.player.pos, place);
  return s;
}

export function watch(s, ticks, input = () => ({})) {
  for (let i = 0; i < ticks; i++) {
    step(s, input(i));
    const p = s.player.pos;
    assert.ok(finite(p) && finite(s.player.vel), `tick ${i}: non-finite player`);
    assert.ok(!inRock(p), `tick ${i}: inside an island at ${p.toArray()}`);
    assert.ok(standingOn(s), `tick ${i}: nothing under the player at ${p.toArray()}`);
  }
}

// Walk from the landing in direction k of 8 for `walk` ticks, then idle for
// `idle` ticks. Counts teleports (a jump over 3 m in one tick) from the 300th
// idle tick on, so one fall and respawn after walking off is allowed.
export function walkOff(place, k, walk, idle = 600) {
  const s = lose("skiff", place, { thrust: 1 }, false);
  const a = (k * Math.PI) / 4;
  const move = { x: Math.cos(a), z: Math.sin(a) };
  let previous = s.player.pos.clone();
  let idleTeleports = 0;
  for (let i = 0; i < walk + idle; i++) {
    step(s, i < walk ? move : {});
    const p = s.player.pos;
    assert.ok(finite(p), `dir ${k}, tick ${i}: non-finite`);
    assert.ok(!inRock(p), `dir ${k}, tick ${i}: inside an island at ${p.toArray()}`);
    if (i >= walk + 300 && p.distanceTo(previous) > 3) idleTeleports++;
    previous = p.clone();
  }
  return { s, idleTeleports };
}
