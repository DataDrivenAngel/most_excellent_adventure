import assert from "node:assert/strict";
import { buildColliders } from "../../src/contact.js";
import { grappleCandidates, isTargetValid, sightEye } from "../../src/grapple-candidates.js";
import { anchor, chest, createState, deckLocal, install, step } from "../../src/sim.js";
import { MAX_RANGE } from "../../src/targeting.js";
import { ceilingAt, groundAt, islands } from "../../src/terrain.js";
import { PerspectiveCamera } from "../../vendor/three.core.min.js";

// Shared by grapple-sight-and-json.test.js (starter) and
// grapple-sight-skiff.test.js. It sits in a dot folder because `node --test`
// with no arguments loads every .js file under test/ except those in
// dot-named paths.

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

// The ship moves, turns and banks while the player walks the deck; every 4th
// tick each candidate's distance, validity and sight agree with the sampled test.
export function sightWhileMoving(parts) {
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
}

// The player stands on island tops with the ship placed around them; a ring the
// sampled test puts behind rock is never a valid target.
export function rockHidesRings(parts) {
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
}
