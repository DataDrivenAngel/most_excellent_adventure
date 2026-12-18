import assert from "node:assert/strict";
import test from "node:test";
import { example } from "../src/hull.js";
import { createState, install, moor, unmoor } from "../src/sim.js";
import { docks } from "../src/terrain.js";
import { Group, Matrix4, Vector3 } from "../vendor/three.module.min.js";

const layout = await import("../src/mooring-layout.js").catch(() => ({}));
const view = await import("../src/mooring-view.js").catch(() => ({}));

// The dock markers and the mooring rope, read from state and never written to
// it. The modules load softly, so each test fails on its own assertion while
// they are missing. No WebGL: the scene graph is plain Three.js objects.

function berthed() {
  const s = createState();
  assert.equal(moor(s), true);
  return s;
}

test("every dock gets a post, a lantern and a berth circle, built once", () => {
  const scene = new Group();
  const v = view.makeMooringView(scene);
  assert.equal(v.posts.length, docks.length);
  assert.equal(v.rings.length, docks.length);
  const count = v.group.children.length;
  v.update(createState());
  v.update(berthed());
  assert.equal(v.group.children.length, count, "meshes are built once");
  for (const [i, ring] of v.rings.entries()) {
    assert.equal(ring.position.y, docks[i].y);
    assert.equal(ring.position.x, docks[i].x);
    assert.equal(ring.position.z, docks[i].z);
    // The berth circle traces the berth: the dock's radius, lying flat, unscaled.
    assert.equal(ring.geometry.parameters.radius, docks[i].r);
    assert.equal(ring.rotation.x, Math.PI / 2);
    assert.equal(ring.rotation.y, 0);
    assert.equal(ring.rotation.z, 0);
    assert.deepEqual(ring.scale.toArray(), [1, 1, 1]);
  }
  for (const [i, post] of v.posts.entries()) {
    const at = layout.dockPost(i);
    assert.equal(post.position.x, at.x);
    assert.equal(post.position.y, at.y, "the post stands at the layout's sunk foot");
    assert.equal(post.position.z, at.z);
    const body = post.children.find((c) => c.geometry?.type === "CylinderGeometry");
    assert.ok(body, `dock ${i} post has no body`);
    assert.equal(body.geometry.parameters.radiusBottom, layout.POST_FOOT);
    // The body stands on its foot and reaches the rope's end at the post top.
    assert.equal(body.geometry.parameters.height, layout.POST_HEIGHT);
    assert.equal(body.position.y, layout.POST_HEIGHT / 2);
    const lantern = post.children.find((c) => c.material?.type === "MeshBasicMaterial");
    assert.ok(lantern, `dock ${i} post has no lantern`);
    assert.equal(lantern.material.fog, false, "the lantern reads through the fog");
    const above = lantern.position.y - layout.POST_HEIGHT;
    assert.ok(above >= 0 && above <= 0.5, `the lantern sits on top of the post: ${above} m above`);
  }
});

test("berth circles show only while the ship is not moored, the rope only while it is", () => {
  const v = view.makeMooringView(new Group());
  const free = createState();
  v.update(free);
  assert.ok(v.rings.every((ring) => ring.visible));
  assert.equal(v.rope.visible, false);
  const s = berthed();
  v.update(s);
  assert.ok(v.rings.every((ring) => !ring.visible));
  assert.equal(v.rope.visible, true);
  unmoor(s);
  v.update(s);
  assert.equal(v.rope.visible, false, "the rope is gone on the cast-off frame");
  assert.ok(v.rings.every((ring) => ring.visible));
});

test("the view never writes to state", () => {
  const v = view.makeMooringView(new Group());
  for (const s of [createState(), berthed()]) {
    const before = JSON.stringify(s);
    v.update(s);
    assert.equal(JSON.stringify(s), before);
  }
});

test("the rope sags below the straight line by an amount set by its length", () => {
  const line = layout.mooringLine(berthed());
  const out = { x: 0, y: 0, z: 0 };
  layout.ropePoint(line, 0, out);
  assert.deepEqual(out, line.from);
  layout.ropePoint(line, 1, out);
  for (const k of ["x", "y", "z"]) assert.ok(Math.abs(out[k] - line.to[k]) < 1e-9);
  layout.ropePoint(line, 0.5, out);
  const straight = (line.from.y + line.to.y) / 2;
  assert.ok(Math.abs(straight - out.y - layout.ropeSag(line.length)) < 1e-9);
  assert.ok(layout.ropeSag(line.length) > 0);
  assert.ok(layout.ropeSag(10) > layout.ropeSag(5), "a longer rope sags more");
});

// The drawn rope, segment by segment, from the instance matrices.
function drawnEnds(rope) {
  const matrix = new Matrix4();
  const ends = [];
  for (let i = 0; i < rope.count; i++) {
    rope.getMatrixAt(i, matrix);
    const a = new Vector3(0, -0.5, 0).applyMatrix4(matrix);
    const b = new Vector3(0, 0.5, 0).applyMatrix4(matrix);
    ends.push([a, b]);
  }
  return ends;
}

// Moored states for the rope checks: both docks, berths off centre and above
// and below dock height, three banks and a yaw sweep, on the starter and a
// custom hull.
function* mooredSweep() {
  for (const parts of [null, example(false)])
    for (const dock of docks)
      for (const [dx, dy, dz] of [
        [1, 1, -1],
        [-2, -3, 1],
        [0, 3.5, 2],
        [2, 0, 2],
      ])
        for (const bank of [0, 0.35, -0.35])
          for (let k = 0; k < 24; k++) {
            const s = createState();
            if (parts) install(s, structuredClone(parts), true);
            s.ship.pos.set(dock.x + dx, dock.y + dy, dock.z + dz);
            assert.equal(moor(s), true);
            s.ship.yaw = (k * Math.PI) / 12;
            s.ship.bank = bank;
            yield s;
          }
}

// Segment i spans rope points i and i + 1 (ropePoints) and is drawn
// ROPE_OVERLAP longer, half past each end. The instance matrices are float32:
// with every coordinate under 64 m a translation entry rounds by at most
// 2^-24 * 64 = 3.8e-6 m, so under 6.6e-6 m over three axes, and the rotation
// and scale entries (times 0.5) add about 1e-7 m: 1.03e-7 m for entries under
// 2, and the real entries are under 1.4. FLOAT32_SLACK covers both.
const ROPE_OVERLAP = 0.002;
const FLOAT32_SLACK = 1e-5;
const WORLD_BOUND = 64;

test("each drawn rope segment spans its own two rope points", () => {
  const v = view.makeMooringView(new Group());
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
  let states = 0;
  for (const s of mooredSweep()) {
    v.update(s);
    const line = layout.mooringLine(s);
    const ends = drawnEnds(v.rope);
    assert.equal(ends.length, 10);
    const label = `dock ${line.dock} yaw ${s.ship.yaw.toFixed(2)} bank ${s.ship.bank}`;
    for (const [i, pair] of ends.entries()) {
      for (const [j, end] of pair.entries()) {
        const at = layout.ropePoints(line)[i + j];
        assert.ok(
          Math.max(Math.abs(at.x), Math.abs(at.y), Math.abs(at.z)) < WORLD_BOUND,
          `${label}: the float32 slack assumes coordinates under ${WORLD_BOUND} m`,
        );
        const off = dist(end, at);
        assert.ok(
          off <= ROPE_OVERLAP / 2 + FLOAT32_SLACK,
          `${label}: segment ${i} end ${j} is ${off} m from its rope point`,
        );
      }
    }
    states++;
  }
  assert.equal(states, 1152);
});

test("garbage state hides the rope and keeps the markers", () => {
  const v = view.makeMooringView(new Group());
  const s = berthed();
  s.ship.pos.x = Number.NaN;
  v.update(s);
  assert.equal(v.rope.visible, false);
  assert.equal(v.posts.length, docks.length);
});
