import assert from "node:assert/strict";
import test from "node:test";
import { BUOY, buoyParts } from "../src/buoy.js";

const view = await import("../src/buoy-view.js").catch(() => ({}));

// The drawn navigation buoy: one group at the measured point, one mesh per part
// from buoy.js. The module loads softly, so each test fails on its own assertion
// while it is missing. No WebGL: the scene graph is plain Three.js objects.

const make = () => view.makeBuoyView?.();

test("the group stands at the buoy point, upright and unscaled", () => {
  const group = make();
  assert.ok(group?.isGroup, "makeBuoyView returns a group");
  assert.deepEqual(group.position.toArray(), [BUOY.x, BUOY.y, BUOY.z]);
  assert.deepEqual(group.rotation.toArray().slice(0, 3), [0, 0, 0]);
  assert.deepEqual(group.scale.toArray(), [1, 1, 1]);
});

test("the group holds one mesh per part and nothing else", () => {
  const group = make();
  assert.ok(group, "makeBuoyView returns a group");
  const parts = buoyParts();
  assert.equal(group.children.length, parts.length);
  for (const mesh of group.children) {
    assert.ok(mesh.isMesh, `${mesh.type} is a mesh`);
    assert.equal(mesh.children.length, 0);
  }
});

test("each mesh has its part's offset, shape, size and colour", () => {
  const group = make();
  assert.ok(group, "makeBuoyView returns a group");
  for (const [i, part] of buoyParts().entries()) {
    const mesh = group.children[i];
    assert.ok(mesh, `mesh ${i} for ${part.kind}`);
    assert.deepEqual(mesh.position.toArray(), [0, part.y, 0], part.kind);
    assert.deepEqual(mesh.rotation.toArray().slice(0, 3), [0, 0, 0], part.kind);
    assert.deepEqual(mesh.scale.toArray(), [1, 1, 1], part.kind);
    const g = mesh.geometry.parameters;
    if (part.shape === "sphere") {
      assert.equal(mesh.geometry.type, "SphereGeometry", part.kind);
      assert.equal(g.radius, part.radius, part.kind);
    } else {
      assert.equal(mesh.geometry.type, "CylinderGeometry", part.kind);
      assert.equal(g.radiusTop, part.radius, part.kind);
      assert.equal(g.radiusBottom, part.radius, part.kind);
      assert.equal(g.height, part.height, part.kind);
    }
    assert.equal(mesh.material.color.getHex(), part.color, part.kind);
  }
});

test("two calls return two independent groups", () => {
  const a = make();
  const b = make();
  assert.ok(a && b, "makeBuoyView returns a group");
  assert.notEqual(a, b);
  a.position.x += 5;
  a.children[0].position.y += 1;
  a.children[0].material.color.setHex(0);
  const fresh = make();
  assert.deepEqual(b.position.toArray(), [BUOY.x, BUOY.y, BUOY.z]);
  assert.deepEqual(fresh.position.toArray(), [BUOY.x, BUOY.y, BUOY.z]);
  const first = buoyParts()[0];
  for (const group of [b, fresh]) {
    assert.equal(group.children[0].position.y, first.y);
    assert.equal(group.children[0].material.color.getHex(), first.color);
    for (const [i, mesh] of group.children.entries()) assert.notEqual(mesh, a.children[i]);
  }
});
