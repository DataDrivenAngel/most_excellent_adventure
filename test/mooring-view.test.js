import assert from "node:assert/strict";
import test from "node:test";
import { createState, moor, unmoor } from "../src/sim.js";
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

test("every dock gets a post, a lantern and a berth ring, built once", () => {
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
    // The ring traces the berth: the dock's radius, lying flat, unscaled.
    assert.equal(ring.geometry.parameters.radius, docks[i].r);
    assert.equal(ring.rotation.x, Math.PI / 2);
    assert.equal(ring.rotation.y, 0);
    assert.equal(ring.rotation.z, 0);
    assert.deepEqual(ring.scale.toArray(), [1, 1, 1]);
  }
  for (const [i, post] of v.posts.entries()) {
    const at = layout.dockPost(i);
    assert.equal(post.position.x, at.x);
    assert.equal(post.position.z, at.z);
    const lantern = post.children.find((c) => c.material?.type === "MeshBasicMaterial");
    assert.ok(lantern, `dock ${i} post has no lantern`);
    assert.equal(lantern.material.fog, false, "the lantern reads through the fog");
    assert.ok(lantern.position.y >= layout.POST_HEIGHT, "the lantern sits on top of the post");
  }
});

test("rings show only while the ship is not moored, the rope only while it is", () => {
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
  view.ropePoint(line, 0, out);
  assert.deepEqual(out, line.from);
  view.ropePoint(line, 1, out);
  for (const k of ["x", "y", "z"]) assert.ok(Math.abs(out[k] - line.to[k]) < 1e-9);
  view.ropePoint(line, 0.5, out);
  const straight = (line.from.y + line.to.y) / 2;
  assert.ok(Math.abs(straight - out.y - view.ropeSag(line.length)) < 1e-9);
  assert.ok(view.ropeSag(line.length) > 0);
  assert.ok(view.ropeSag(10) > view.ropeSag(5), "a longer rope sags more");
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

test("the drawn rope runs from the line's start to its end", () => {
  const v = view.makeMooringView(new Group());
  for (const yaw of [0, 1, 2.5]) {
    const s = berthed();
    s.ship.yaw = yaw;
    v.update(s);
    const line = layout.mooringLine(s);
    const ends = drawnEnds(v.rope);
    // Each segment is drawn 0.002 m longer than its span so no gap shows, so
    // its ends land within that overlap of the line's points.
    const close = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 2e-3;
    const first = ends[0];
    const last = ends[ends.length - 1];
    assert.ok(close(first[0], line.from) || close(first[1], line.from), `yaw ${yaw} start`);
    assert.ok(close(last[0], line.to) || close(last[1], line.to), `yaw ${yaw} end`);
    for (let i = 1; i < ends.length; i++) {
      const joined = ends[i - 1].some((p) => ends[i].some((q) => close(p, q)));
      assert.ok(joined, `yaw ${yaw}: segments ${i - 1} and ${i} do not meet`);
    }
  }
});

test("garbage state hides the rope and keeps the markers", () => {
  const v = view.makeMooringView(new Group());
  const s = berthed();
  s.ship.pos.x = Number.NaN;
  v.update(s);
  assert.equal(v.rope.visible, false);
  assert.equal(v.posts.length, docks.length);
});
