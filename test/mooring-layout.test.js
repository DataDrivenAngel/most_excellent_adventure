import assert from "node:assert/strict";
import test from "node:test";
import { catalog, cell, example, piece, placementError } from "../src/hull.js";
import { starter } from "../src/parts.js";
import { anchor, createState, install, moor } from "../src/sim.js";
import { docks, groundAt, islands } from "../src/terrain.js";
import { Vector3 } from "../vendor/three.core.min.js";
import { Object3D } from "../vendor/three.module.min.js";

const layout = await import("../src/mooring-layout.js").catch(() => ({}));

// Where each dock's mooring post stands, and the line from a moored hull to it.
// Plain data from terrain and ship state; no scene objects. The module is loaded
// softly, so each test fails on its own assertion while it is missing.

// A post stands this close to its dock point at most, so the rope stays short.
const POST_REACH = 8;
// The line from any moored hull to its post is never longer than this (m).
const LINE_MAX = 14;

const json = (value) => JSON.parse(JSON.stringify(value));

function mooredAt(dockIndex, parts) {
  const s = createState();
  if (parts) install(s, parts, true);
  const dock = docks[dockIndex];
  s.ship.pos.set(dock.x + 1, dock.y + 1, dock.z - 1);
  assert.equal(moor(s), true);
  return s;
}

// Each candidate tie point on the hull, ship-local: the placed parts, and on
// the starter hull its cleats as well.
function localCandidates(ship) {
  const placed = Object.values(ship.parts)
    .filter((p) => Number.isFinite(p.x))
    .map((p) => ({ x: p.x, y: p.y ?? 0, z: p.z }));
  return ship.parts.hull?.type === "hull" ? [...layout.STARTER_CLEATS, ...placed] : placed;
}

function nearest(points, to) {
  let best = null;
  for (const point of points) {
    const d = Math.hypot(point.x - to.x, point.y - to.y, point.z - to.z);
    if (!best || d < best.d) best = { point, d };
  }
  return best.point;
}

// The candidate nearest `to`, posed through the sim's own deckWorld (anchor).
const nearestCandidate = (ship, to) =>
  nearest(
    localCandidates(ship).map((c) => anchor(ship, { local: new Vector3(c.x, c.y, c.z) })),
    to,
  );

const near = (a, b, label) => {
  for (const k of ["x", "y", "z"]) assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${label} ${k}`);
};

test("every dock has a post on real ground, outside the berth and close by", () => {
  for (let i = 0; i < docks.length; i++) {
    const dock = docks[i];
    const post = layout.dockPost(i);
    assert.ok(post, `dock ${i} has no post`);
    const ground = groundAt(post.x, post.z);
    assert.notEqual(ground, null, `dock ${i} post is over open air`);
    const sunk = ground - post.y;
    assert.ok(sunk > 0 && sunk <= 0.1, `dock ${i} post foot ${sunk} m into the ground`);
    const reach = Math.hypot(post.x - dock.x, post.z - dock.z);
    assert.ok(reach > dock.r, `dock ${i} post inside the berth (${reach} m)`);
    assert.ok(reach <= POST_REACH, `dock ${i} post ${reach} m from the dock`);
    assert.ok(post.height > 0);
    assert.deepEqual(json(post), post);
  }
});

test("each post's foot is below the ground all round, so no gap shows on a slope", () => {
  for (let i = 0; i < docks.length; i++) {
    const post = layout.dockPost(i);
    for (let k = 0; k < 64; k++) {
      const a = (k * 2 * Math.PI) / 64;
      const x = post.x + layout.POST_FOOT * Math.cos(a);
      const z = post.z + layout.POST_FOOT * Math.sin(a);
      const ground = groundAt(x, z);
      assert.ok(
        ground !== null && ground >= post.y,
        `dock ${i} foot edge ${k}: ground ${ground}, foot ${post.y}`,
      );
    }
  }
});

// Docks that do not exist: every 5 degrees round each island, 5 m and 8 m off
// the rim vertex nearest that bearing. A post must stand on any ground, not
// only under the two real docks.
function syntheticDocks() {
  const out = [];
  for (const [island, land] of islands.entries()) {
    const rim = land.cliffs.map((faces) => faces[0][0]);
    for (let deg = 0; deg < 360; deg += 5) {
      const a = (deg * Math.PI) / 180;
      let vertex = rim[0];
      let off = Number.POSITIVE_INFINITY;
      for (const v of rim) {
        const b = Math.atan2(v.z - land.z, v.x - land.x);
        const d = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
        if (d < off) [off, vertex] = [d, v];
      }
      const radius = Math.hypot(vertex.x - land.x, vertex.z - land.z);
      for (const gap of [5, 8]) {
        const x = land.x + (radius + gap) * Math.cos(a);
        const z = land.z + (radius + gap) * Math.sin(a);
        out.push({ x, z, island, label: `island ${island} at ${deg} deg, ${gap} m out` });
      }
    }
  }
  return out;
}

// The lowest ground under a foot's edge, sampled finer than the layout does.
function footEdgeGaps(post) {
  const gaps = [];
  for (let k = 0; k < 64; k++) {
    const a = (k * 2 * Math.PI) / 64;
    const r = layout.POST_FOOT;
    const ground = groundAt(post.x + r * Math.cos(a), post.z + r * Math.sin(a));
    if (ground !== null && ground < post.y) gaps.push(post.y - ground);
  }
  return gaps;
}

test("a post for any dock round any island has no gap under its foot", () => {
  const docksRound = syntheticDocks();
  assert.equal(docksRound.length, 576);
  let posts = 0;
  const gapped = [];
  for (const dock of docksRound) {
    const post = layout.postFor(dock);
    if (!post) continue;
    posts++;
    assert.ok(Number.isFinite(post.y), `${dock.label}: foot ${post.y}`);
    assert.ok(post.y < groundAt(post.x, post.z), `${dock.label}: foot above the centre ground`);
    const gaps = footEdgeGaps(post);
    if (gaps.length) gapped.push(`${dock.label}: ${Math.max(...gaps).toFixed(3)} m`);
  }
  assert.equal(posts, 576, "every synthetic dock gets a post");
  assert.deepEqual(gapped.slice(0, 5), [], `${gapped.length} of ${posts} posts show a gap`);
});

// A stand-in ground for postFoot: a plane falling `slope` per metre toward +x
// from 0 at the origin, with no ground where `missing` says so.
const plane =
  (slope, missing = () => false) =>
  (x, z) =>
    missing(x, z) ? null : -slope * x;
const footOn = (slope, missing) => layout.postFoot(0, 0, plane(slope, missing));

test("a post's foot sits below the lowest ground round its edge", () => {
  const flat = layout.postFoot(0, 0, plane(0));
  assert.ok(flat < 0, `flat ground: foot ${flat}`);
  for (const slope of [0.1, 0.5, 1]) {
    const foot = layout.postFoot(0, 0, plane(slope));
    const lowest = -slope * layout.POST_FOOT;
    assert.ok(foot < lowest, `slope ${slope}: foot ${foot}, lowest edge ground ${lowest}`);
    assert.ok(foot >= lowest + flat - 1e-12, `slope ${slope}: sunk no deeper than on flat ground`);
  }
});

test("missing ground round a foot is skipped, and with none the centre ground decides", () => {
  // Half the edge over open air: the foot follows the ground that is there.
  const downhillGone = footOn(0.5, (x) => x > 0.01);
  assert.ok(Number.isFinite(downhillGone));
  assert.ok(downhillGone < 0, "never above the centre ground");
  const uphillGone = footOn(0.5, (x) => x < -0.01);
  assert.ok(uphillGone < -0.5 * layout.POST_FOOT, `downhill edge kept: foot ${uphillGone}`);
  // The edge entirely over open air: as on flat ground at the centre's height.
  const ringGone = footOn(0.5, (x, z) => Math.hypot(x, z) > 0.01);
  assert.equal(ringGone, layout.postFoot(0, 0, plane(0)));
  // Non-numbers are missing ground, not NaN feet.
  const nan = layout.postFoot(0, 0, (x, z) => (Math.hypot(x, z) > 0.01 ? Number.NaN : 0));
  assert.equal(nan, layout.postFoot(0, 0, plane(0)));
  // No ground at the centre: no post.
  const centreGone = plane(0.5, (x) => x > 0.5);
  assert.equal(layout.postFoot(1, 0, centreGone), null);
});

// Three rules the plane tests above cannot tell apart from their look-alikes: a
// missing edge point is skipped, not read as height 0; the centre's own ground
// is in the minimum; and a missing centre means no post, whatever the edge.
test("off a plane, the foot skips missing edge ground, counts the centre and needs it", () => {
  const raisedHalf = (x) => (x > 0.01 ? null : 1 - 0.5 * x);
  assert.equal(layout.postFoot(0, 0, raisedHalf), 0.99, "height 1, downhill half missing");
  const pit = (x, z) => Math.hypot(x, z);
  const inPit = layout.postFoot(0, 0, pit);
  assert.ok(inPit <= -0.01, `a pit under the centre: foot ${inPit}`);
  const hole = (x, z) => (Math.hypot(x, z) < 0.05 ? null : 0.2);
  assert.equal(layout.postFoot(0, 0, hole), null, "a hole under the centre only");
});

test("each post stands clear of the island's triangle seams", () => {
  // groundAt picks a wedge by angle, so a point on a seam can miss in one
  // engine and hit in another. A post 5 cm off in any direction is still on
  // the same ground.
  for (let i = 0; i < docks.length; i++) {
    const post = layout.dockPost(i);
    for (const [dx, dz] of [
      [0.05, 0],
      [-0.05, 0],
      [0, 0.05],
      [0, -0.05],
    ]) {
      assert.notEqual(groundAt(post.x + dx, post.z + dz), null, `dock ${i} ${dx} ${dz}`);
    }
    const land = islands[docks[i].island];
    const sector = (Math.atan2(post.z - land.z, post.x - land.x) * 32) / (2 * Math.PI);
    const offSeam = Math.abs(sector - Math.round(sector));
    assert.ok(offSeam > 0.1, `dock ${i} post sits on a wedge seam (${offSeam})`);
  }
});

test("a bad dock index has no post", () => {
  for (const index of [-1, 99, 1.5, Number.NaN, "0", null, undefined]) {
    assert.equal(layout.dockPost(index), null, `index ${String(index)}`);
  }
});

test("postFor and postFoot give null on bad input and never throw", () => {
  const real = docks[0];
  for (const [label, dock] of [
    ["null", null],
    ["undefined", undefined],
    ["{}", {}],
    ["island 'length'", { ...real, island: "length" }],
    ["island '__proto__'", { ...real, island: "__proto__" }],
    ["island '0'", { ...real, island: "0" }],
    ["island 1.5", { ...real, island: 1.5 }],
    ["island -1", { ...real, island: -1 }],
    ["island 99", { ...real, island: 99 }],
    ["x NaN", { ...real, x: Number.NaN }],
    ["z Infinity", { ...real, z: Number.POSITIVE_INFINITY }],
    ["x as a string", { ...real, x: String(real.x) }],
    ["z missing", { x: real.x, island: real.island }],
  ]) {
    assert.equal(layout.postFor(dock), null, label);
  }
  assert.deepEqual(layout.postFor(real), layout.dockPost(0), "a real dock still gets its post");
  for (const [x, z] of [
    [Number.NaN, 0],
    [0, Number.NaN],
    [Number.POSITIVE_INFINITY, 0],
    ["3", 0],
    [undefined, 0],
  ]) {
    assert.equal(layout.postFoot(x, z), null, `postFoot(${String(x)}, ${String(z)})`);
  }
});

test("no line while the ship is not moored", () => {
  assert.equal(layout.mooringLine(createState()), null);
});

test("moored at spawn the line runs to dock 0, at the destination to dock 1", () => {
  for (const index of [0, 1]) {
    const s = mooredAt(index);
    const line = layout.mooringLine(s);
    assert.ok(line, `no line at dock ${index}`);
    assert.equal(line.dock, index);
    const post = layout.dockPost(index);
    assert.deepEqual(line.to, { x: post.x, y: post.y + post.height, z: post.z });
    const { from, to } = line;
    const length = Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z);
    assert.ok(Math.abs(line.length - length) < 1e-9);
    assert.deepEqual(json(line), line);
  }
});

test("turning half a circle at the berth moves the line to the nearest part", () => {
  for (const parts of [undefined, example(true)]) {
    const s = mooredAt(0, parts);
    const starts = [];
    for (let k = 0; k <= 8; k++) {
      s.ship.yaw = (k * Math.PI) / 8;
      const line = layout.mooringLine(s);
      near(line.from, nearestCandidate(s.ship, line.to), `yaw step ${k}`);
      assert.ok(line.length <= LINE_MAX, `line ${line.length} m at yaw step ${k}`);
      starts.push(line.from);
    }
    assert.notDeepEqual(starts[0], starts[8], "the far side of the hull should take the line");
  }
});

// The renderer poses the ship as rotation.set(bank, yaw, 0, "YXZ"): roll about
// the bow axis first, then yaw. A ship-local point through that pose.
function rendered(ship, local) {
  const body = new Object3D();
  body.position.set(ship.pos.x, ship.pos.y, ship.pos.z);
  body.rotation.set(ship.bank, ship.yaw, 0, "YXZ");
  body.updateMatrixWorld(true);
  return body.localToWorld(new Vector3(local.x, local.y, local.z));
}

test("banked or level, the line starts where the sim and the renderer put the hull point", () => {
  for (const parts of [undefined, example(true)]) {
    for (const bank of [0, 0.35, -0.35]) {
      const s = mooredAt(0, parts);
      s.ship.bank = bank;
      for (let k = 0; k < 16; k++) {
        s.ship.yaw = (k * Math.PI) / 8;
        const line = layout.mooringLine(s);
        const label = `bank ${bank} yaw step ${k}`;
        near(line.from, nearestCandidate(s.ship, line.to), `${label} sim`);
        const drawn = nearest(
          localCandidates(s.ship).map((c) => rendered(s.ship, c)),
          line.to,
        );
        near(line.from, drawn, `${label} renderer`);
      }
    }
  }
});

// Every single piece the builder accepts on the starter hull, in any socket,
// level and rotation.
function starterSingles() {
  const singles = [];
  for (const type of Object.keys(catalog))
    for (const y of [0, 1, 2])
      for (let x = -5; x <= 5; x++)
        for (let z = -5; z <= 5; z++)
          for (let rotation = 0; rotation < 4; rotation++) {
            const p = piece(type, x, z, y, rotation);
            if (!placementError(starter(), p)) singles.push(p);
          }
  return singles;
}

test("a starter with one placed piece still ties off from its near rail", () => {
  const singles = starterSingles();
  assert.ok(singles.length > 20, `${singles.length} legal single pieces`);
  for (const index of [0, 1]) {
    const bare = mooredAt(index);
    const lengths = [];
    for (let k = 0; k < 16; k++) {
      bare.ship.yaw = (k * Math.PI) / 8;
      lengths.push(layout.mooringLine(bare).length);
    }
    for (const p of singles) {
      const parts = starter();
      parts[cell(p.x, p.z, p.y)] = p;
      const s = mooredAt(index, parts);
      for (let k = 0; k < 16; k++) {
        s.ship.yaw = (k * Math.PI) / 8;
        const line = layout.mooringLine(s);
        const label = `dock ${index} ${p.type}@${p.x},${p.y},${p.z} r${p.rotation} yaw step ${k}`;
        assert.ok(
          line.length <= lengths[k] + 1e-9,
          `${label}: ${line.length} m, bare ${lengths[k]} m`,
        );
        // Cleats and the placed piece together: the nearest of all of them.
        near(line.from, nearestCandidate(s.ship, line.to), label);
      }
    }
  }
});

test("a line from posts built once equals the line that builds its own post", () => {
  const posts = docks.map((_, i) => layout.dockPost(i));
  let lines = 0;
  for (const parts of [undefined, example(false), example(true)])
    for (const dock of docks)
      for (const [dx, dy, dz] of [
        [1, 1, -1],
        [-2, -3, 1],
        [0, 3.5, 2],
        [2, 0, 2],
      ])
        for (const bank of [0, 0.35, -0.35])
          for (let k = 0; k < 12; k++) {
            const s = createState();
            if (parts) install(s, structuredClone(parts), true);
            s.ship.pos.set(dock.x + dx, dock.y + dy, dock.z + dz);
            assert.equal(moor(s), true);
            s.ship.yaw = (k * Math.PI) / 6;
            s.ship.bank = bank;
            const own = layout.mooringLine(s);
            assert.ok(own);
            assert.deepEqual(layout.mooringLine(s, posts), own);
            lines++;
          }
  assert.equal(lines, 864);
});

test("the line is deterministic and the same from a state restored from JSON", () => {
  const a = layout.mooringLine(mooredAt(1, example(false)));
  const b = layout.mooringLine(mooredAt(1, example(false)));
  assert.deepEqual(a, b);
  const s = mooredAt(1, example(false));
  const restored = json(s);
  assert.deepEqual(layout.mooringLine(restored), layout.mooringLine(s));
});

test("garbage state gives no line and never throws", () => {
  const cases = [
    (s) => {
      s.ship.parts = {};
    },
    (s) => {
      s.ship.parts = null;
    },
    (s) => {
      s.ship.pos.x = Number.NaN;
    },
    (s) => {
      s.ship.yaw = Number.NaN;
    },
    (s) => {
      s.ship.bank = Number.POSITIVE_INFINITY;
    },
    (s) => {
      s.ship.moored = { x: Number.NaN };
    },
    (s) => {
      s.ship.parts = { hull: { type: "keel", x: Number.NaN, z: 0, health: 100 } };
    },
    (s) => {
      s.ship.pos = null;
    },
  ];
  for (const [i, spoil] of cases.entries()) {
    const s = mooredAt(0);
    spoil(s);
    assert.equal(layout.mooringLine(s), null, `case ${i}`);
  }
  assert.equal(layout.mooringLine({}), null);
  assert.equal(layout.mooringLine(null), null);
});
