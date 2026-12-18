import assert from "node:assert/strict";
import test from "node:test";
import { groundAt, islands } from "../src/terrain.js";

const layout = await import("../src/mooring-layout.js");

// shoreAnchors(x, z, y): each island's tie point on its top nearest (x, z),
// found from the island geometry alone. Every island in the table gets one, so
// the tests walk `islands` rather than naming any.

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
      const shore = layout.shoreAnchors(x, z, land.y + 1)[index];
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
      const shore = layout.shoreAnchors(
        land.x + (rim + 2) * Math.cos(a),
        land.z + (rim + 2) * Math.sin(a),
        land.y,
      )[index];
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

test("one entry per island, each on its own island and measured from the query", () => {
  // Between two islands' centres, nudged toward the second.
  const [a, b] = [islands[1], islands[2]];
  const x = a.x + (b.x - a.x) * 0.6;
  const z = a.z + (b.z - a.z) * 0.6;
  const shores = layout.shoreAnchors(x, z, 0);
  assert.equal(shores.length, islands.length);
  for (const [index, shore] of shores.entries()) {
    if (!shore) continue;
    assert.equal(shore.island, index);
    assert.equal(shore.distance, Math.hypot(shore.edge.x - x, shore.edge.z - z));
  }
  // Clear margins here (about 8 m against 14 m), so the radius ranks them.
  const d = (land) => Math.hypot(x - land.x, z - land.z) - land.r;
  assert.ok(shores[1] && shores[2]);
  assert.equal(shores[1].distance < shores[2].distance, d(a) < d(b));
});

test("the anchor is the same on every call", () => {
  const land = islands[3];
  const first = layout.shoreAnchors(land.x + 30, land.z + 4, 1);
  assert.deepEqual(layout.shoreAnchors(land.x + 30, land.z + 4, 1), first);
});

test("garbage in gives an empty list, never a throw", () => {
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
    assert.deepEqual(layout.shoreAnchors(...args), [], JSON.stringify(args));
  }
});

test("over any island's top every entry is null, the island's own included", () => {
  for (const [index, land] of islands.entries()) {
    for (const a of BEARINGS) {
      const r = rimAlong(land, a) / 2;
      const x = land.x + r * Math.cos(a);
      const z = land.z + r * Math.sin(a);
      const shores = layout.shoreAnchors(x, z, land.y + 1);
      assert.equal(shores.length, islands.length, `island ${index}`);
      assert.ok(
        shores.every((shore) => shore === null),
        `island ${index} bearing ${a}`,
      );
    }
  }
});
