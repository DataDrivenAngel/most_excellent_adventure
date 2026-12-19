import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { WIND } from "../src/aero.js";
import { collide } from "../src/contact.js";
import { example, lookout } from "../src/hull.js";
import { createState, install, moor, mooringCheck } from "../src/sim.js";
import { docks, groundAt, islands } from "../src/terrain.js";
import { Box3, Group, Matrix4, Vector3 } from "../vendor/three.module.min.js";

const layout = await import("../src/mooring-layout.js");
const view = await import("../src/mooring-view.js");

// No pole stands on an island for mooring. The rope runs from the hull to a
// small anchor lying on the island's top at the point nearest the berth, at a
// dock and at a shore alike, and each dock keeps only its lamp, on the ground.

const HULLS = [
  ["starter", null],
  ["narrow custom hull", () => example(false)],
  ["wide custom hull", () => example(true)],
  ["lookout hull", () => lookout()],
];
// The anchor fits in this cube (m).
const ANCHOR_MAX = 0.6;
// The lamp's underside lies at most this far (m) below the ground at its
// centre, and never above it: it is set on the lowest ground round the old
// post's foot.
const LAMP_SINK = 0.1;
// No bottom corner of the lamp is more than CORNER_FLOAT (m) above the ground
// under it, nor more than CORNER_SINK into it. Resting on its lowest corner,
// the lamp at dock 1 sinks 0.175 m at the opposite corner and 0.087 m at its
// centre: the ground falls that much across the cube's diagonal. At dock 0
// every corner is 0.010 m in.
const CORNER_FLOAT = 0.001;
const CORNER_SINK = 0.2;
const CORNERS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
// The rope's end is within this (m) of its height rule.
const END_TOLERANCE = 0.001;
// How far (m) the rope's end may lie from the oracle's nearest top point: the
// rim is sampled every RIM_STEP.
const RIM_STEP = 0.02;
const NEAR_TOLERANCE = 0.03;

function fitted(parts) {
  const s = createState();
  if (parts) install(s, parts(), true);
  return s;
}

// The island table's rims, sampled every RIM_STEP between a quarter and three
// quarters of each rim segment (a tie point keeps off the wedge seams at the
// segment ends), and each sample pulled 1 m toward the island's centre, as a
// shore anchor is.
const oracle = islands.map((land) => {
  const corners = land.cliffs.map((faces) => faces[0][0]);
  const tops = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / RIM_STEP);
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      if (t < 0.25 || t > 0.75) continue;
      const rim = { x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) };
      const inward = Math.hypot(land.x - rim.x, land.z - rim.z);
      tops.push({
        rim,
        x: rim.x + (land.x - rim.x) / inward,
        z: rim.z + (land.z - rim.z) / inward,
      });
    }
  }
  return { corners, tops };
});

function inside(corners, x, z) {
  let sum = 0;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    const [ax, az, bx, bz] = [a.x - x, a.z - z, b.x - x, b.z - z];
    sum += Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
  }
  return Math.abs(sum) > Math.PI;
}

// The top point of island `index` nearest (x, z), by the sampled rim.
function nearestTop(index, x, z) {
  let best = null;
  for (const top of oracle[index].tops) {
    const d = Math.hypot(top.rim.x - x, top.rim.z - z);
    if (!best || d < best.d) best = { ...top, d };
  }
  return best;
}

function rimAlong(land, a) {
  let r = 0;
  while (groundAt(land.x + (r + 0.05) * Math.cos(a), land.z + (r + 0.05) * Math.sin(a)) !== null)
    r += 0.05;
  return r;
}

// Dock berths at both docks, off centre and above and below dock height, at
// four headings.
function* dockBerths(parts) {
  for (const [index, dock] of docks.entries())
    for (const [dx, dy, dz] of [
      [0, 0, 0],
      [1, 1, -1],
      [-2, -3, 1],
      [2, 3.5, 2],
    ])
      for (let k = 0; k < 4; k++) {
        const s = fitted(parts);
        s.ship.pos.set(dock.x + dx, dock.y + dy, dock.z + dz);
        assert.equal(moor(s), true);
        assert.equal(s.ship.moored.kind, "dock");
        s.ship.yaw = (k * Math.PI) / 2;
        yield { s, island: dock.island, label: `dock ${index} at ${dx},${dy},${dz} k ${k}` };
      }
}

// Shore berths round every island on eight bearings, 3 and 5 m off the rim,
// bow in, at the height of the top there.
function* shoreBerths(parts) {
  for (const [index, land] of islands.entries())
    for (let b = 0; b < 8; b++) {
      const a = (b * Math.PI) / 4 + Math.PI / 32;
      const rim = rimAlong(land, a);
      const top = groundAt(land.x + (rim - 1) * Math.cos(a), land.z + (rim - 1) * Math.sin(a));
      for (const off of [3, 5]) {
        const s = fitted(parts);
        s.ship.wind.set(WIND.x, 0, WIND.z);
        s.ship.pos.set(land.x + (rim + off) * Math.cos(a), top, land.z + (rim + off) * Math.sin(a));
        s.ship.yaw = Math.atan2(-Math.cos(a), -Math.sin(a));
        if (collide({ ...s.ship, pos: s.ship.pos.clone(), vel: s.ship.vel.clone() })) continue;
        const check = mooringCheck(s);
        if (!check.ok || check.kind !== "shore") continue;
        assert.equal(moor(s), true);
        yield { s, label: `island ${index} bearing ${b} off ${off}` };
      }
    }
}

function assertOnTop(line, island, label) {
  const ground = groundAt(line.to.x, line.to.z);
  assert.notEqual(ground, null, `${label}: no ground under the rope's end`);
  const off = line.to.y - ground - layout.ANCHOR_LIFT;
  assert.ok(Math.abs(off) < END_TOLERANCE, `${label}: end ${off} m off its lift`);
  for (const [other, { corners }] of oracle.entries())
    assert.equal(inside(corners, line.to.x, line.to.z), other === island, `${label}: ${other}`);
}

test("the rope's end rests a named lift above the ground", () => {
  assert.ok(layout.ANCHOR_LIFT > 0 && layout.ANCHOR_LIFT <= 0.1, `${layout.ANCHOR_LIFT}`);
});

test("at a dock the rope ends on the dock's island top, at the point nearest the berth", () => {
  let lines = 0;
  for (const [hull, parts] of HULLS)
    for (const { s, island, label } of dockBerths(parts)) {
      const line = layout.mooringLine(s);
      const where = `${hull}, ${label}`;
      assert.ok(line, `${where}: no line`);
      assertOnTop(line, island, where);
      const { x, z } = s.ship.moored;
      const top = nearestTop(island, x, z);
      const off = Math.hypot(line.to.x - top.x, line.to.z - top.z);
      assert.ok(off <= NEAR_TOLERANCE, `${where}: ${off.toFixed(3)} m from the nearest top point`);
      lines++;
    }
  assert.equal(lines, HULLS.length * docks.length * 16);
});

test("at a shore the rope ends on the stored anchor, on the ground, nearest the berth", () => {
  const islandsSeen = new Set();
  let lines = 0;
  for (const [hull, parts] of HULLS)
    for (const { s, label } of shoreBerths(parts)) {
      const line = layout.mooringLine(s);
      const where = `${hull}, ${label}`;
      const { anchor, x, z } = s.ship.moored;
      assert.equal(line.to.x, anchor.x, where);
      assert.equal(line.to.z, anchor.z, where);
      const island = oracle.findIndex(({ corners }) => inside(corners, anchor.x, anchor.z));
      assert.ok(island >= 0, `${where}: anchor on no island`);
      assertOnTop(line, island, where);
      const top = nearestTop(island, x, z);
      const off = Math.hypot(line.to.x - top.x, line.to.z - top.z);
      assert.ok(off <= NEAR_TOLERANCE, `${where}: ${off.toFixed(3)} m from the nearest top point`);
      islandsSeen.add(island);
      lines++;
    }
  assert.equal(islandsSeen.size, islands.length, "every island gave a shore berth");
  assert.ok(lines >= 100, `${lines} shore lines`);
});

// Every mesh under the view's group, so a mesh the view no longer names (a
// left-over pole or stake) is still found.
function meshes(root) {
  const out = [];
  root.traverse((o) => {
    if (o.isMesh) out.push(o);
  });
  return out;
}

function lastDrawnEnd(rope) {
  const matrix = new Matrix4();
  rope.getMatrixAt(rope.count - 1, matrix);
  return new Vector3(0, 0.5, 0).applyMatrix4(matrix);
}

test("no pole or stake anywhere; the anchor lies at the rope's end only while moored", () => {
  for (const [hull, parts] of HULLS) {
    const v = view.makeMooringView(new Group());
    assert.equal(v.posts, undefined, hull);
    assert.equal(v.stake, undefined, hull);
    assert.ok(v.anchor, `${hull}: no anchor`);
    assert.equal(v.anchor.parent, v.group, hull);
    const own = new Set([...v.rings, ...v.lamps, v.rope, ...meshes(v.anchor)]);
    const all = meshes(v.group);
    assert.equal(all.length, own.size, `${hull}: meshes the view does not name`);
    for (const mesh of all) assert.ok(own.has(mesh), `${hull}: a mesh the view does not name`);
    const anchorParts = meshes(v.anchor).length;
    assert.ok(anchorParts >= 2 && anchorParts <= 3, `${hull}: ${anchorParts} anchor parts`);

    v.update(fitted(parts));
    assert.equal(v.anchor.visible, false, `${hull}: anchor while free`);
    const count = v.group.children.length;
    const berths = [dockBerths(parts).next().value, shoreBerths(parts).next().value];
    for (const { s, label } of berths) {
      const where = `${hull}, ${label}`;
      v.update(s);
      const line = layout.mooringLine(s);
      assert.equal(v.anchor.visible, true, where);
      const at = v.anchor.position;
      assert.ok(at.distanceTo(new Vector3(line.to.x, line.to.y, line.to.z)) < 1e-9, where);
      assert.ok(lastDrawnEnd(v.rope).distanceTo(at) < 0.002, `${where}: rope end off the anchor`);
      // Precise: from the vertices, so the turn toward the hull does not grow the box.
      const size = new Box3().setFromObject(v.anchor, true).getSize(new Vector3());
      assert.ok(Math.max(size.x, size.y, size.z) <= ANCHOR_MAX, `${where}: ${size.toArray()}`);
    }
    v.update(fitted(parts));
    assert.equal(v.anchor.visible, false, `${hull}: anchor after cast-off`);
    assert.equal(v.group.children.length, count, `${hull}: built once`);
  }
});

test("each dock keeps a lamp, at the old post's foot, resting on the ground", () => {
  const v = view.makeMooringView(new Group());
  assert.equal(v.lamps.length, docks.length);
  for (const [i, lamp] of v.lamps.entries()) {
    const foot = layout.dockPost(i);
    assert.equal(lamp.position.x, foot.x);
    assert.equal(lamp.position.z, foot.z);
    assert.equal(lamp.material.fog, false, "the lamp reads through the fog");
    const underside = lamp.position.y - lamp.geometry.parameters.height / 2;
    const gap = underside - groundAt(lamp.position.x, lamp.position.z);
    assert.ok(gap <= 0 && gap >= -LAMP_SINK, `dock ${i}: underside ${gap} m from the ground`);
    const half = lamp.geometry.parameters.width / 2;
    for (const [dx, dz] of CORNERS) {
      const ground = groundAt(lamp.position.x + dx * half, lamp.position.z + dz * half);
      const corner = underside - ground;
      assert.ok(
        corner <= CORNER_FLOAT,
        `dock ${i} corner ${dx},${dz}: ${corner} m above the ground`,
      );
      assert.ok(
        corner >= -CORNER_SINK,
        `dock ${i} corner ${dx},${dz}: ${corner} m into the ground`,
      );
    }
  }
});

// A codec writer reads the netcode handoff for what ship.moored.anchor means.
// At a dock it is still the old post's top, which nothing draws or ties to.
test("the netcode handoff says a dock berth's anchor is a legacy point", () => {
  const doc = readFileSync(
    resolve(import.meta.dirname, "../docs/netcode-handoff.md"),
    "utf8",
  ).replace(/\s+/g, " ");
  for (const stale of [
    "top of its mooring post",
    "with its post's `anchor`",
    "`anchor` the plain `{ x, y, z }` tie point",
  ])
    assert.ok(!doc.includes(stale), `the handoff still says "${stale}"`);
  for (const said of [
    "For a dock berth, `anchor` is a fixed legacy point, the old post top (`dockPost(i)` plus its height), which nothing draws or ties to",
    "Only a shore berth's `anchor` is where the rope ends.",
  ])
    assert.ok(doc.includes(said), `the handoff does not say "${said}"`);

  for (const [i, dock] of docks.entries()) {
    const s = createState();
    s.ship.pos.set(dock.x, dock.y, dock.z);
    assert.equal(moor(s), true);
    const post = layout.dockPost(i);
    const top = { x: post.x, y: post.y + post.height, z: post.z };
    assert.deepEqual(s.ship.moored.anchor, top, `dock ${i}: the berth keeps the old post top`);
    const end = layout.mooringLine(s).to;
    assert.ok(end.y < top.y - 1, `dock ${i}: the rope ends on the ground, not at the post top`);
  }
});
