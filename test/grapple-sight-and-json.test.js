import assert from "node:assert/strict";
import test from "node:test";
import { buildColliders } from "../src/contact.js";
import { grappleCandidates, isTargetValid, sightEye } from "../src/grapple-candidates.js";
import { example } from "../src/hull.js";
import { anchor, attach, chest, createState, deckLocal, install, step } from "../src/sim.js";
import { MAX_RANGE } from "../src/targeting.js";
import { ceilingAt, groundAt, islands } from "../src/terrain.js";
import { PerspectiveCamera } from "../vendor/three.core.min.js";

// Grapple targeting against an independent sampled sight test, while the ship
// moves, turns and banks and the player stands on the deck or on an island.
// Hostile targets parsed from JSON must never be valid, attach, or throw.
// Seeded PRNG only.

const END_CAP = 0.4; // m before the ring the hull test ignores (its own mount)
const STEP = 0.05; // m between sight samples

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

const inRock = ({ x, y, z }) => {
  const top = groundAt(x, z);
  const bottom = ceilingAt(x, z);
  return top !== null && bottom !== null && y < top && y > bottom;
};

// Sampled sight from eye to ring: "rock" or "hull" when a sample is inside one
// (with a margin, so grazing lines are left undecided), "clear" when every
// sample keeps the margin, else "edge".
function sampledSight(ship, eye, ring) {
  const colliders = buildColliders(ship).filter((c) => ship.parts[c.part].type !== "empty");
  const start = deckLocal(ship, eye);
  const end = deckLocal(ship, ring);
  const holders = colliders.filter(
    (c) => c.local.distanceTo(start) < c.r || c.local.distanceTo(end) < c.r,
  );
  const length = eye.distanceTo(ring);
  let edge = false;
  for (let d = STEP; d < length - STEP; d += STEP) {
    const t = d / length;
    const world = eye.clone().lerp(ring, t);
    if (inRock(world)) return "rock";
    if (length - d <= END_CAP + 0.02) continue;
    const local = start.clone().lerp(end, t);
    for (const c of colliders) {
      if (holders.includes(c)) continue;
      const gap = local.distanceTo(c.local) - c.r;
      if (gap < -0.02) return "hull";
      if (gap < 0.02) edge = true;
    }
  }
  return edge ? "edge" : "clear";
}

function camera(s) {
  const cam = new PerspectiveCamera(74, 1, 0.035, 500);
  cam.position.copy(sightEye(s.player));
  cam.lookAt(anchor(s.ship, 0).add(anchor(s.ship, 1)).multiplyScalar(0.5));
  cam.updateMatrixWorld();
  return cam;
}

function check(s, where) {
  const chestPoint = s.player.pos.clone();
  chestPoint.y += chest;
  let decided = 0;
  for (const c of grappleCandidates(s, camera(s), { x: 0.3, z: -1 })) {
    const ring = anchor(s.ship, c.id);
    assert.ok(Math.abs(c.distance - ring.distanceTo(chestPoint)) < 1e-9, `${where}: distance`);
    assert.equal(isTargetValid(s, c.id), c.inSight && c.distance <= MAX_RANGE, `${where}: valid`);
    const sight = sampledSight(s.ship, sightEye(s.player), ring);
    if (sight === "edge") continue;
    decided++;
    assert.equal(c.inSight, sight === "clear", `${where}: ring ${c.id} sampled ${sight}`);
  }
  return decided;
}
for (const [label, parts] of [
  ["starter", null],
  ["skiff", () => example(false)],
]) {
  test(`${label}: ring sight and reach hold while the ship moves, turns and banks`, () => {
    const rand = prng(11);
    const s = createState();
    if (parts) install(s, parts(), true);
    let decided = 0;
    for (let i = 0; i < 400; i++) {
      s.ship.vel.set(6 * Math.cos(i / 40), 0.5 * Math.sin(i / 25), 6 * Math.sin(i / 40));
      s.ship.turn = 0.8 * Math.sin(i / 30);
      s.ship.bank = 0.25 * Math.sin(i / 17);
      step(s, { x: rand() * 2 - 1, z: rand() * 2 - 1 });
      if (i % 4 === 0) decided += check(s, `tick ${i}`);
    }
    assert.ok(decided > 100, `fixture: ${decided} decided samples`);
  });

  test(`${label}: from island tops, rings behind rock are never in sight`, () => {
    const rand = prng(23);
    const s = createState();
    if (parts) install(s, parts(), true);
    let rock = 0;
    for (let i = 0; i < 300; i++) {
      const land = islands[1 + Math.floor(rand() * 3)];
      const a = rand() * Math.PI * 2;
      const r = rand() * land.r * 0.9;
      const x = land.x + Math.cos(a) * r;
      const z = land.z + Math.sin(a) * r;
      const top = groundAt(x, z);
      if (top === null) continue;
      s.player.pos.set(x, top, z);
      s.ship.pos.set(x + rand() * 30 - 15, top - 12 + rand() * 18, z + rand() * 30 - 15);
      s.ship.yaw = rand() * Math.PI * 2;
      for (const id of [0, 1]) {
        if (sampledSight(s.ship, sightEye(s.player), anchor(s.ship, id)) !== "rock") continue;
        rock++;
        assert.equal(isTargetValid(s, id), false, `sample ${i}, ring ${id}`);
      }
    }
    assert.ok(rock > 20, `fixture: ${rock} rings behind rock`);
  });
}

const HOSTILE = [
  '"0"',
  "1.5",
  "-1",
  "2",
  "1e21",
  "null",
  "true",
  "[]",
  "[0]",
  "{}",
  '{"fixed":null}',
  '{"fixed":[1,2,3]}',
  '{"fixed":{"x":"1","y":0,"z":0}}',
  '{"fixed":{"x":1e309,"y":0,"z":0}}',
  '{"__proto__":{"fixed":{"x":0,"y":0,"z":0}}}',
  '{"local":{"x":0,"y":0,"z":0},"part":"__proto__"}',
  '{"local":{"x":0,"y":0,"z":0},"part":"constructor"}',
  '{"local":{"x":0,"y":0,"z":0},"part":"hasOwnProperty"}',
  '{"local":{"x":0,"y":0,"z":0},"part":["hull"]}',
  '{"local":{"x":0,"y":0,"z":0},"part":null}',
  '{"local":{"x":0,"y":0,"z":0},"part":"nope"}',
  '{"local":"0,0,0","part":"hull"}',
  '{"local":{"x":0,"y":0},"part":"hull"}',
  '{"fixed":{"x":1000,"y":0,"z":0}}',
];

test("hostile grapple targets parsed from JSON are never valid and never attach", () => {
  for (const hull of [null, () => example(false)]) {
    const s = createState();
    if (hull) install(s, hull(), true);
    const before = JSON.stringify(s);
    for (const raw of HOSTILE) {
      const target = JSON.parse(raw);
      assert.equal(isTargetValid(s, target), false, raw);
      attach(s, target);
      assert.equal(s.player.rope, null, raw);
    }
    assert.equal(JSON.stringify(s), before, "a refused target changes nothing");
  }
});
