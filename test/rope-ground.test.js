import assert from "node:assert/strict";
import test from "node:test";
import { WIND } from "../src/aero.js";
import { collide } from "../src/contact.js";
import { createState, moor, mooringCheck, unmoor } from "../src/sim.js";
import { ceilingAt, docks, groundAt, islands } from "../src/terrain.js";
import { Group, Matrix4, Vector3 } from "../vendor/three.module.min.js";

const layout = await import("../src/mooring-layout.js");
const view = await import("../src/mooring-view.js");
const { shoreAnchors } = layout;

// The mooring rope never runs through the ground: at a shore it ties to a
// short stake at the anchor, and every drawn point of any rope stays above the
// ground it crosses. The anchor itself, the sim and the berth rules do not
// change.

// The rope is 0.03 m thick; its centre line keeps at least this much above the
// ground (m), so a sliver of air shows under the cord.
const MIN_CLEARANCE = 0.04;
// Each drawn segment runs 0.001 m past its rope point, and the instance
// matrices are float32.
const DRAWN_SLACK = 0.002;
const RISES = [-3.9, -2, -1, 0, 1, 2, 3.9];
const BEARINGS = Array.from({ length: 8 }, (_, k) => (k * Math.PI) / 4 + Math.PI / 32);
// Knee to waist high (m).
const STAKE_MIN = 0.5;
const STAKE_MAX = 1.1;

function rimAlong(land, a) {
  let r = 0;
  while (groundAt(land.x + (r + 0.05) * Math.cos(a), land.z + (r + 0.05) * Math.sin(a)) !== null)
    r += 0.05;
  return r;
}

// Shore berths round every island on every bearing, 3 to 6 m off the rim (or
// the offsets given), from 3.9 m below to 3.9 m above the top there, bow and
// stern in.
function* shoreSweep(offsets = [3, 4.5, 6]) {
  for (const [island, land] of islands.entries())
    for (const a of BEARINGS) {
      const rim = rimAlong(land, a);
      const top = groundAt(land.x + (rim - 1) * Math.cos(a), land.z + (rim - 1) * Math.sin(a));
      for (const off of offsets)
        for (const rise of RISES)
          for (const turn of [0, Math.PI]) {
            const s = createState();
            s.ship.wind.set(WIND.x, 0, WIND.z);
            s.ship.pos.set(
              land.x + (rim + off) * Math.cos(a),
              top + rise,
              land.z + (rim + off) * Math.sin(a),
            );
            s.ship.yaw = Math.atan2(-Math.cos(a), -Math.sin(a)) + turn;
            if (collide({ ...s.ship, pos: s.ship.pos.clone(), vel: s.ship.vel.clone() })) continue;
            const check = mooringCheck(s);
            if (!check.ok || check.kind !== "shore") continue;
            assert.equal(moor(s), true);
            const deg = ((a * 180) / Math.PI).toFixed(0);
            yield { s, label: `island ${island} bearing ${deg} off ${off} rise ${rise}` };
          }
    }
}

// Dock berths at both docks, off centre and from 3.9 m below to 3.9 m above
// dock height, three banks and a yaw sweep.
function* dockSweep() {
  for (const dock of docks)
    for (const [dx, dy, dz] of [
      [1, 1, -1],
      [-2, -3, 1],
      [0, 3.5, 2],
      [2, 0, 2],
      [0, -3.9, 0],
      [0, 3.9, 0],
    ])
      for (const bank of [0, 0.35, -0.35])
        for (let k = 0; k < 24; k++) {
          const s = createState();
          s.ship.pos.set(dock.x + dx, dock.y + dy, dock.z + dz);
          assert.equal(moor(s), true);
          assert.equal(s.ship.moored.kind, "dock");
          s.ship.yaw = (k * Math.PI) / 12;
          s.ship.bank = bank;
          yield {
            s,
            label: `dock ${docks.indexOf(dock)} at ${dx},${dy},${dz} bank ${bank} k ${k}`,
          };
        }
}

// The drawn rope's inner vertices (both ends of each segment but the rope's
// own two ends), from the instance matrices.
function drawnVertices(rope) {
  const matrix = new Matrix4();
  const out = [];
  for (let i = 0; i < rope.count; i++) {
    rope.getMatrixAt(i, matrix);
    if (i > 0) out.push(new Vector3(0, -0.5, 0).applyMatrix4(matrix));
    if (i < rope.count - 1) out.push(new Vector3(0, 0.5, 0).applyMatrix4(matrix));
  }
  return out;
}

function belowGround(points) {
  return points.filter((p) => {
    const ground = groundAt(p.x, p.z);
    return ground !== null && p.y < ground + MIN_CLEARANCE - DRAWN_SLACK;
  });
}

const rimOf = (land) => land.cliffs.map((faces) => faces[0][0]);
function insideRim(land, x, z) {
  const rim = rimOf(land);
  let inside = false;
  for (let i = 0, j = rim.length - 1; i < rim.length; j = i++) {
    const a = rim[i];
    const b = rim[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

// The rope as drawn before the ground rule: a parabola below the straight line,
// its midpoint 0.06 m lower per metre of rope.
function plainRope(line, n) {
  const { from, to } = line;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return {
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t - 4 * t * (1 - t) * (line.length * 0.06),
      z: from.z + (to.z - from.z) * t,
    };
  });
}

// Whether a polyline stays CLEAR above the ground, sampled 16 times along each
// segment, and where a segment comes in over a rim, at the rim itself (found by
// halving). CLEAR is a little over the layout's clearance, so a rope this test
// calls clear is one the ground rule must leave alone.
const CLEAR = 0.06;
function clears(points) {
  const at = (a, b, t) => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  });
  const low = (p) => {
    const ground = groundAt(p.x, p.z);
    return ground !== null && p.y < ground + CLEAR;
  };
  const over = (p) => groundAt(p.x, p.z) !== null;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    for (let k = 0; k <= 16; k++) {
      if (low(at(a, b, k / 16))) return false;
      if (k === 0 || over(at(a, b, (k - 1) / 16)) || !over(at(a, b, k / 16))) continue;
      let outside = (k - 1) / 16;
      let inside = k / 16;
      for (let h = 0; h < 40; h++) {
        const mid = (outside + inside) / 2;
        if (over(at(a, b, mid))) inside = mid;
        else outside = mid;
      }
      if (low(at(a, b, inside))) return false;
    }
  }
  return true;
}

// The island whose shore anchor the berth took.
function anchorIsland(s) {
  const { x, y, z } = s.ship.pos;
  const { anchor } = s.ship.moored;
  return shoreAnchors(x, z, y).findIndex((a) => a && a.x === anchor.x && a.z === anchor.z);
}

test("no drawn point of a shore or dock rope sits below the ground", () => {
  const v = view.makeMooringView(new Group());
  const low = [];
  let shores = 0;
  let berths = 0;
  for (const { s, label } of shoreSweep()) {
    v.update(s);
    assert.equal(v.rope.visible, true, label);
    for (const p of belowGround(drawnVertices(v.rope))) low.push(`${label}: y ${p.y.toFixed(3)}`);
    shores++;
  }
  for (const { s, label } of dockSweep()) {
    v.update(s);
    assert.equal(v.rope.visible, true, label);
    for (const p of belowGround(drawnVertices(v.rope))) low.push(`${label}: y ${p.y.toFixed(3)}`);
    berths++;
  }
  assert.equal(shores, 997);
  assert.equal(berths, 864);
  assert.deepEqual(low.slice(0, 5), [], `${low.length} drawn rope points below the ground`);
});

test("a dock rope that already clears the ground is drawn exactly as before", () => {
  let clear = 0;
  for (const { s, label } of dockSweep()) {
    const line = layout.mooringLine(s);
    const plain = plainRope(line, layout.ROPE_SEGMENTS);
    if (!clears(plain)) continue;
    assert.deepEqual(layout.ropePoints(line), plain, label);
    clear++;
  }
  assert.equal(clear, 743, "dock ropes that clear the ground");
});

test("a shore berth ties to a knee-high stake on the anchor's island, no gap under it", () => {
  let stakes = 0;
  for (const { s, label } of shoreSweep()) {
    const { anchor } = s.ship.moored;
    const island = anchorIsland(s);
    assert.ok(island >= 0, `${label}: no island gave this anchor`);
    const line = layout.mooringLine(s);
    const { stake } = line;
    assert.ok(stake, `${label}: no stake`);
    assert.equal(stake.x, anchor.x, label);
    assert.equal(stake.z, anchor.z, label);
    assert.equal(stake.y, layout.postFoot(anchor.x, anchor.z), label);
    assert.ok(stake.height >= STAKE_MIN && stake.height <= STAKE_MAX, `${label}: ${stake.height}`);
    assert.deepEqual(line.to, { x: stake.x, y: stake.y + stake.height, z: stake.z }, label);
    assert.ok(line.to.y - anchor.y >= STAKE_MIN - 0.05, `${label}: top at the ground`);
    assert.ok(insideRim(islands[island], stake.x, stake.z), `${label}: off its island`);
    for (const [other, land] of islands.entries())
      if (other !== island)
        assert.ok(!insideRim(land, stake.x, stake.z), `${label}: on island ${other}`);
    for (let k = 0; k < 64; k++) {
      const a = (k * 2 * Math.PI) / 64;
      const r = layout.POST_FOOT;
      const ground = groundAt(stake.x + r * Math.cos(a), stake.z + r * Math.sin(a));
      assert.ok(ground === null || ground >= stake.y, `${label}: gap at ${k}`);
    }
    stakes++;
  }
  assert.equal(stakes, 997);
});

test("a dock berth has no stake, in the layout or the view", () => {
  const v = view.makeMooringView(new Group());
  for (const { s, label } of dockSweep()) {
    assert.equal(layout.mooringLine(s).stake, null, label);
    v.update(s);
    assert.equal(v.stake.visible, false, label);
  }
});

test("the stake shows while shore-moored and goes on cast-off", () => {
  const v = view.makeMooringView(new Group());
  const count = v.group.children.length;
  const free = createState();
  v.update(free);
  assert.equal(v.stake.visible, false);
  const { value } = shoreSweep().next();
  const { s } = value;
  v.update(s);
  const { stake } = layout.mooringLine(s);
  assert.equal(v.stake.visible, true);
  assert.deepEqual(v.stake.position.toArray(), [stake.x, stake.y, stake.z]);
  assert.equal(v.stake.parent, v.group);
  unmoor(s);
  v.update(s);
  assert.equal(v.stake.visible, false, "the stake is gone on the cast-off frame");
  assert.equal(v.rope.visible, false);
  assert.equal(v.group.children.length, count, "the stake is built once");
});

test("a corrupt shore anchor gives no stake, no rope and never throws", () => {
  const v = view.makeMooringView(new Group());
  for (const [name, spoil] of [
    [
      "NaN",
      (m) => {
        m.anchor = { x: Number.NaN, y: 0, z: 0 };
      },
    ],
    [
      "string",
      (m) => {
        m.anchor = "post";
      },
    ],
    [
      "string field",
      (m) => {
        m.anchor = { ...m.anchor, x: String(m.anchor.x) };
      },
    ],
    [
      "null",
      (m) => {
        m.anchor = null;
      },
    ],
    [
      "missing",
      (m) => {
        delete m.anchor;
      },
    ],
    [
      "over open air",
      (m) => {
        m.anchor = { x: 500, y: 0, z: 500 };
      },
    ],
  ]) {
    const { s } = shoreSweep().next().value;
    v.update(s);
    assert.equal(v.stake.visible, true, name);
    spoil(s.ship.moored);
    assert.equal(layout.mooringLine(s), null, name);
    v.update(s);
    assert.equal(v.stake.visible, false, name);
    assert.equal(v.rope.visible, false, name);
  }
});

// How deep (m) a rope's straight segments run into an island: below its top and
// above its underside, sampled 16 times along each segment.
function rockCut(points) {
  let deepest = 0;
  for (let i = 1; i < points.length; i++)
    for (let k = 1; k < 16; k++) {
      const a = points[i - 1];
      const b = points[i];
      const t = k / 16;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      const z = a.z + (b.z - a.z) * t;
      const top = groundAt(x, z);
      if (top === null || y >= top) continue;
      const underside = ceilingAt(x, z);
      if (underside === null || y > underside) deepest = Math.max(deepest, top - y);
    }
  return deepest;
}

// A rope's segments are straight, so over a ridge of the top one can dip a
// little below the ground between two lifted points (at most 0.051 m, on one
// rope, in the sweeps below); never more than this (m).
const RIDGE_DIP = 0.06;

test("no rope runs through an island, even from a cleat tucked under its rim", () => {
  const deep = [];
  let ropes = 0;
  const sweeps = [shoreSweep([0.5, 1, 1.5, 2, 2.5, 3, 4.5, 6]), dockSweep()];
  for (const sweep of sweeps)
    for (const { s, label } of sweep) {
      const cut = rockCut(layout.ropePoints(layout.mooringLine(s)));
      if (cut > RIDGE_DIP) deep.push(`${label}: ${cut.toFixed(3)} m`);
      ropes++;
    }
  assert.ok(ropes > 2500, `${ropes} ropes`);
  assert.deepEqual(deep.slice(0, 5), [], `${deep.length} of ${ropes} ropes cut into an island`);
});

// No dock in the table hangs a rope low over the ground after the rim bend, so
// lines across each island's top, dock (stake null) and shore (with a stake),
// check the lift directly.
test("a rope hung low across an island's top is lifted clear at every point, dock or shore", () => {
  for (const [index, land] of islands.entries())
    for (const stake of [null, { x: 0, y: 0, z: 0, height: 0.8 }]) {
      const label = `island ${index} ${stake ? "shore" : "dock"}`;
      const end = (dx) => {
        const x = land.x + dx * land.r * 0.7;
        return { x, y: groundAt(x, land.z) + 0.15, z: land.z };
      };
      const from = end(-1);
      const to = end(1);
      const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
      const line = { dock: stake ? null : 0, stake, from, to, length };
      assert.equal(clears(plainRope(line, layout.ROPE_SEGMENTS)), false, `${label}: hangs clear`);
      const points = layout.ropePoints(line);
      assert.deepEqual(points[0], from, label);
      assert.deepEqual(belowGround(points.slice(1, -1)), [], label);
    }
});
