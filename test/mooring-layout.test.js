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
        assert.ok(line.length <= lengths[k] + 1e-9, `${label}: ${line.length} m, bare ${lengths[k]} m`);
        // Cleats and the placed piece together: the nearest of all of them.
        near(line.from, nearestCandidate(s.ship, line.to), label);
      }
    }
  }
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
