import assert from "node:assert/strict";
import test from "node:test";
import { groundAt, islands } from "../src/terrain.js";

const layout = await import("../src/mooring-layout.js");

// shoreAnchor(x, z, y): the tie point on the top of the island whose rim is
// nearest (x, z), found from the island geometry alone. Every island in the
// table gets one, so the tests walk `islands` rather than naming any.

const json = (value) => JSON.parse(JSON.stringify(value));
// Eight bearings, each half a wedge (of 32) off the seams, where a downward
// ray can miss the top and rimAlong would stop short.
const BEARINGS = Array.from({ length: 8 }, (_, k) => (k * Math.PI) / 4 + Math.PI / 32);

// The rim's distance from an island's centre along a bearing, by stepping out
// until the island's top is gone.
function rimAlong(land, a) {
  let r = 0;
  while (groundAt(land.x + (r + 0.05) * Math.cos(a), land.z + (r + 0.05) * Math.sin(a)) !== null)
    r += 0.05;
  return r;
}

test("every island has a shore anchor on its top on every bearing", () => {
  for (const [index, land] of islands.entries()) {
    for (const a of BEARINGS) {
      const rim = rimAlong(land, a);
      const x = land.x + (rim + 3) * Math.cos(a);
      const z = land.z + (rim + 3) * Math.sin(a);
      const label = `island ${index} bearing ${((a * 180) / Math.PI).toFixed(0)}`;
      const shore = layout.shoreAnchor(x, z, land.y + 1);
      assert.ok(shore, label);
      assert.equal(shore.island, index, label);
      assert.equal(shore.y, groundAt(shore.x, shore.z), label);
      assert.notEqual(shore.y, null, label);
      // Inside the rim and close to the query, which is 3 m out: the seam
      // margin may move the rim point a little off a rim vertex. The reported
      // horizontal distance and rise are measured from the query point.
      const fromCentre = Math.hypot(shore.x - land.x, shore.z - land.z);
      assert.ok(fromCentre < Math.hypot(x - land.x, z - land.z), label);
      assert.ok(shore.distance > 0 && shore.distance <= 4, `${label}: ${shore.distance}`);
      assert.equal(shore.rise, land.y + 1 - shore.y, label);
      assert.deepEqual(json(shore), shore, label);
    }
  }
});

test("each shore anchor stands clear of the wedge seams", () => {
  for (const [index, land] of islands.entries()) {
    for (const a of BEARINGS) {
      const rim = rimAlong(land, a);
      const shore = layout.shoreAnchor(
        land.x + (rim + 2) * Math.cos(a),
        land.z + (rim + 2) * Math.sin(a),
        land.y,
      );
      for (const [dx, dz] of [
        [0.05, 0],
        [-0.05, 0],
        [0, 0.05],
        [0, -0.05],
      ])
        assert.notEqual(groundAt(shore.x + dx, shore.z + dz), null, `island ${index} ${a}`);
      const sector = (Math.atan2(shore.z - land.z, shore.x - land.x) * 32) / (2 * Math.PI);
      assert.ok(Math.abs(sector - Math.round(sector)) > 0.1, `island ${index} ${a} on a seam`);
    }
  }
});

test("the anchor belongs to the island whose rim is nearest", () => {
  // Halfway between two islands' centres, nudged toward the second.
  const [a, b] = [islands[1], islands[2]];
  const x = a.x + (b.x - a.x) * 0.6;
  const z = a.z + (b.z - a.z) * 0.6;
  const shore = layout.shoreAnchor(x, z, 0);
  assert.ok(shore);
  // Clear margins here (about 8 m against 14 m), so the radius is close enough.
  const d = (land) => Math.hypot(x - land.x, z - land.z) - land.r;
  const nearest = islands.indexOf(islands.reduce((m, l) => (d(l) < d(m) ? l : m)));
  assert.equal(shore.island, nearest);
});

test("the anchor is the same on every call", () => {
  const land = islands[3];
  const first = layout.shoreAnchor(land.x + 30, land.z + 4, 1);
  assert.deepEqual(layout.shoreAnchor(land.x + 30, land.z + 4, 1), first);
});

test("garbage in gives null, never a throw", () => {
  for (const args of [
    [Number.NaN, 0, 0],
    [0, Number.NaN, 0],
    [0, 0, Number.NaN],
    [Number.POSITIVE_INFINITY, 0, 0],
    [0, Number.NEGATIVE_INFINITY, 0],
    ["1", 12, 0],
    [1, 12],
    [],
    [null, null, null],
    [{}, [], true],
  ]) {
    assert.equal(layout.shoreAnchor(...args), null, JSON.stringify(args));
  }
});
