import assert from "node:assert/strict";
import test from "node:test";
import { WIND } from "../src/aero.js";
import { collide } from "../src/contact.js";
import { example, lookout } from "../src/hull.js";
import { createState, install, moor, mooringCheck } from "../src/sim.js";
import { docks, groundAt, islands } from "../src/terrain.js";
import { Box3, Group, Vector3 } from "../vendor/three.module.min.js";

const layout = await import("../src/mooring-layout.js");
const view = await import("../src/mooring-view.js");

// The anchor at the rope's end lies on the island's top, on a slope too: its
// ring end where the rope ends, its shank running away from the hull (seen
// from above) and pitched so that its crown rests on the ground as well.

const HULLS = [
  ["starter", null],
  ["narrow custom hull", () => example(false)],
  ["wide custom hull", () => example(true)],
  ["lookout hull", () => lookout()],
];
// The shank's length (m), ring end to crown.
const SHANK = 0.5;
// The crown end's centre line lies within this (m) of ANCHOR_LIFT above the
// ground under it, and the shank's middle within MIDDLE_TOLERANCE. Below the
// lift it may sink at most CROWN_SINK, or the iron shows in the ground.
const CROWN_TOLERANCE = 0.05;
const CROWN_SINK = 0.02;
const MIDDLE_TOLERANCE = 0.1;
// Lying down: the anchor's world box is no taller (m) than its pitched shank
// plus this, the thickness of its parts lying flat.
const FLAT_HEIGHT = 0.1;

function fitted(parts) {
  const s = createState();
  if (parts) install(s, parts(), true);
  return s;
}

function rimAlong(land, a) {
  let r = 0;
  while (groundAt(land.x + (r + 0.05) * Math.cos(a), land.z + (r + 0.05) * Math.sin(a)) !== null)
    r += 0.05;
  return r;
}

// Dock berths round both berth circles, above and below dock height, at four
// headings, on every hull.
function* dockBerths() {
  for (const [hull, parts] of HULLS)
    for (const [index, dock] of docks.entries())
      for (let k = 0; k < 12; k++)
        for (const r of [0, 2, 3.5])
          for (const rise of [-1, 1])
            for (let y = 0; y < 4; y++) {
              if (r === 0 && k > 0) continue;
              const s = fitted(parts);
              const a = (k * Math.PI) / 6;
              s.ship.pos.set(dock.x + r * Math.cos(a), dock.y + rise, dock.z + r * Math.sin(a));
              s.ship.yaw = (y * Math.PI) / 2;
              if (!moor(s)) continue;
              yield { s, label: `${hull} dock ${index} k ${k} r ${r} rise ${rise} y ${y}` };
            }
}

// Shore berths round every island on 32 bearings, 1 to 5 m off the rim, below
// and above its top there, bow and stern in.
function* shoreBerths() {
  for (const [index, land] of islands.entries())
    for (let b = 0; b < 32; b++) {
      const a = (b * Math.PI) / 16 + 0.03;
      const rim = rimAlong(land, a);
      const top = groundAt(land.x + (rim - 1) * Math.cos(a), land.z + (rim - 1) * Math.sin(a));
      for (const off of [1, 3, 5])
        for (const rise of [-1, 1])
          for (const turn of [0, Math.PI]) {
            const s = createState();
            s.ship.wind.set(WIND.x, 0, WIND.z);
            const r = rim + off;
            s.ship.pos.set(land.x + r * Math.cos(a), top + rise, land.z + r * Math.sin(a));
            s.ship.yaw = Math.atan2(-Math.cos(a), -Math.sin(a)) + turn;
            if (collide({ ...s.ship, pos: s.ship.pos.clone(), vel: s.ship.vel.clone() })) continue;
            const check = mooringCheck(s);
            if (!check.ok || check.kind !== "shore") continue;
            assert.equal(moor(s), true);
            yield {
              s,
              island: index,
              label: `island ${index} bearing ${b} off ${off} rise ${rise}`,
            };
          }
    }
}

// How far (m) a point on the shank's centre line lies above ANCHOR_LIFT over
// the ground under it, or null over no ground.
function offGround(p) {
  const ground = groundAt(p.x, p.z);
  return ground === null ? null : p.y - ground - layout.ANCHOR_LIFT;
}

// The shank's centre line t of the way from the ring end, for a pose
// { yaw, pitch }, in plain numbers.
function alongShank(to, pose, t) {
  const reach = SHANK * t * Math.cos(pose.pitch);
  return {
    x: to.x + reach * Math.cos(pose.yaw),
    y: to.y + SHANK * t * Math.sin(pose.pitch),
    z: to.z - reach * Math.sin(pose.yaw),
  };
}

function assertLies(label, crown, middle) {
  assert.ok(crown === null || Math.abs(crown) <= CROWN_TOLERANCE, `${label}: crown ${crown} m off`);
  assert.ok(crown === null || crown >= -CROWN_SINK, `${label}: crown ${crown} m sunk`);
  assert.ok(
    middle === null || Math.abs(middle) <= MIDDLE_TOLERANCE,
    `${label}: middle ${middle} m`,
  );
}

test("the anchor's pose rests its crown on the ground, dock and shore, in plain numbers", () => {
  assert.equal(layout.ANCHOR_SHANK, SHANK);
  let level = 0;
  let lines = 0;
  const perIsland = islands.map(() => 0);
  for (const { s, label, island } of [...dockBerths(), ...shoreBerths()]) {
    const line = layout.mooringLine(s);
    const pose = layout.anchorPose(line);
    const away = Math.atan2(line.from.z - line.to.z, line.to.x - line.from.x);
    assert.equal(pose.yaw, away, label);
    const crown = offGround(alongShank(line.to, pose, 1));
    if (offGround(alongShank(line.to, { yaw: pose.yaw, pitch: 0 }, 1)) === null) {
      assert.equal(pose.pitch, 0, `${label}: no ground under the crown, so level`);
      level++;
    }
    assertLies(label, crown, offGround(alongShank(line.to, pose, 0.5)));
    if (island !== undefined) perIsland[island]++;
    lines++;
  }
  for (const [i, n] of perIsland.entries()) assert.ok(n >= 100, `island ${i}: ${n} shore berths`);
  assert.ok(lines > 1000, `${lines} lines`);
  assert.equal(level, 0, "no crown in the sweeps lies over no ground");
});

test("the drawn anchor lies down along the rope, its crown away from the hull and on the ground", () => {
  const v = view.makeMooringView(new Group());
  for (const { s, label } of [...dockBerths(), ...shoreBerths()]) {
    v.update(s);
    v.group.updateMatrixWorld(true);
    const { from, to } = layout.mooringLine(s);
    const world = (x) => v.anchor.localToWorld(new Vector3(x, 0, 0));
    const ring = world(0);
    assert.ok(ring.distanceTo(new Vector3(to.x, to.y, to.z)) < 1e-9, `${label}: ring end`);
    const axis = world(1).sub(ring);
    const flat = Math.hypot(axis.x, axis.z);
    const ax = to.x - from.x;
    const az = to.z - from.z;
    const away = (axis.x * ax + axis.z * az) / (flat * Math.hypot(ax, az));
    assert.ok(
      away > 1 - 1e-9,
      `${label}: the shank points ${away} along the rope, away from the hull`,
    );
    assertLies(label, offGround(world(SHANK)), offGround(world(SHANK / 2)));
    const box = new Box3().setFromObject(v.anchor, true).getSize(new Vector3());
    const rise = Math.abs(world(SHANK).y - ring.y);
    assert.ok(box.y <= rise + FLAT_HEIGHT, `${label}: ${box.y} m tall, the shank rises ${rise} m`);
  }
});
