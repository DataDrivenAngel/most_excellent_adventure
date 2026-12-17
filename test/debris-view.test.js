import assert from "node:assert/strict";
import test from "node:test";
import { makeDebrisView, reconcile, tumble } from "../src/debris-view.js";
import { Group } from "../vendor/three.core.min.js";

const body = (id, type = "tile", extra = {}) => ({
  id,
  type,
  x: id,
  y: 2,
  z: -id,
  vx: 0,
  vy: -1,
  vz: 0,
  age: 30,
  resting: false,
  ...extra,
});
const ids = (list) => list.map((b) => b.id);

test("reconcile adds new ids, updates known ones and removes gone ones", () => {
  const shown = new Map([
    [1, "tile"],
    [2, "tile"],
  ]);
  const plan = reconcile(shown, [body(2), body(3)]);
  assert.deepEqual(ids(plan.add), [3]);
  assert.deepEqual(ids(plan.update), [2]);
  assert.deepEqual(plan.remove, [1]);
});

test("reconcile rebuilds a reused id that now has another type", () => {
  const plan = reconcile(new Map([[0, "tile"]]), [body(0, "keel")]);
  assert.deepEqual(plan.remove, [0]);
  assert.deepEqual(ids(plan.add), [0]);
  assert.deepEqual(plan.update, []);
});

test("reconcile with no debris removes every mesh, and with none shown adds all", () => {
  const cleared = reconcile(new Map([[4, "tile"]]), []);
  assert.deepEqual(cleared, { add: [], update: [], remove: [4] });
  const fresh = reconcile(new Map(), [body(0), body(1)]);
  assert.deepEqual(ids(fresh.add), [0, 1]);
  assert.deepEqual(fresh.remove, []);
});

test("the tumble is deterministic, differs by id and lies flat at rest", () => {
  assert.deepEqual(tumble(body(5)), tumble(body(5)));
  assert.notDeepEqual(tumble(body(5)), tumble(body(6)));
  assert.notDeepEqual(tumble(body(5)), tumble(body(5, "tile", { age: 90 })));
  const rest = tumble(body(5, "tile", { resting: true }));
  assert.equal(rest.x, 0);
  assert.equal(rest.z, 0);
});

test("the view keeps one mesh per live body and never writes to state", () => {
  const scene = new Group();
  const view = makeDebrisView(scene);
  const frame = (list) => {
    for (const b of list) Object.freeze(b);
    const debris = Object.freeze(list);
    const before = JSON.stringify(debris);
    view.sync(debris);
    assert.equal(JSON.stringify(debris), before);
  };
  frame([body(0), body(1), body(2)]);
  assert.equal(view.group.children.length, 3);
  const kept = view.group.children[1];
  frame([body(1, "tile", { y: -5 }), body(2), body(3, "keel")]);
  assert.equal(view.group.children.length, 3);
  assert.ok(view.group.children.includes(kept), "a live body keeps its mesh");
  assert.equal(kept.position.x, 1);
  assert.ok(kept.position.y < 0, "the mesh follows the body");
  frame([]);
  assert.equal(view.group.children.length, 0);
});

test("a resting piece sits on its body point, not half under the ground", () => {
  const view = makeDebrisView(new Group());
  view.sync([body(0, "tile", { y: 3, resting: true })]);
  const mesh = view.group.children[0];
  mesh.geometry.computeBoundingBox();
  const bottom = mesh.position.y + mesh.geometry.boundingBox.min.y;
  assert.ok(Math.abs(bottom - 3) < 1e-6, `bottom at ${bottom}`); // float32 geometry
});
