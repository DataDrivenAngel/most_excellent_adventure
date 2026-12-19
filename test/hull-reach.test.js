import assert from "node:assert/strict";
import test from "node:test";
import { dockContact, hullReach, liveColliders } from "../src/contact.js";
import { cell, example, piece } from "../src/hull.js";
import { createState, install } from "../src/sim.js";
import { docks } from "../src/terrain.js";

// A custom hull with its mast on the frame's corner, (5, 5): the sail's top
// sphere lies farther from the origin than the starter's reach.
function cornerHull() {
  const parts = example(false);
  delete parts[cell(1, 0)];
  parts[cell(1, 0)] = piece("keel", 1, 0);
  for (let x = 4; x <= 5; x++) parts[cell(x, 0)] = piece("keel", x, 0);
  for (let z = 1; z <= 4; z++) parts[cell(5, z)] = piece("tile", 5, z);
  parts[cell(5, 5)] = piece("sail", 5, 5);
  return parts;
}

const hulls = [
  ["starter", () => {}],
  ["wide custom hull", (s) => install(s, example(true), true)],
  ["corner-mast custom hull", (s) => install(s, cornerHull(), true)],
];

// The shore check skips an island whose rim is farther than shore reach plus
// hullReach, and the dock sensor a dock farther than hullReach plus its own
// radius, so hullReach must cover every collider sphere's edge.
test("hullReach covers every collider sphere of the starter and custom hulls", () => {
  for (const [hull, fit] of hulls) {
    const state = createState();
    fit(state);
    for (const p of Object.values(state.ship.parts))
      if (p.x !== undefined) assert.ok(Math.abs(p.x) <= 5 && Math.abs(p.z) <= 5, hull);
    const reach = hullReach(state.ship.parts);
    const colliders = liveColliders(state.ship);
    assert.ok(colliders.length > 0, hull);
    for (const shape of colliders) {
      const edge = shape.local.length() + shape.r;
      const label = `${hull}, ${shape.part}: edge ${edge.toFixed(2)} m > reach ${reach}`;
      assert.ok(edge <= reach, label);
    }
  }
});

test("a dock touched only by a corner mast's top sphere is still a contact", () => {
  const state = createState();
  install(state, cornerHull(), true);
  const sail = cell(5, 5);
  const top = liveColliders(state.ship)
    .filter((shape) => shape.part === sail)
    .reduce((a, b) => (b.local.length() > a.local.length() ? b : a));
  const out = top.local.clone().normalize();
  const touch = top.local.clone().addScaledVector(out, top.r + 0.5);
  assert.ok(touch.length() > 9, `dock ${touch.length().toFixed(2)} m from the origin`);
  const dock = docks[0];
  state.ship.pos.set(dock.x - touch.x, dock.y - touch.y, dock.z - touch.z);
  assert.deepEqual(
    { dock: dockContact(state.ship)?.dock, part: dockContact(state.ship)?.part },
    { dock: 0, part: sail },
  );
});
