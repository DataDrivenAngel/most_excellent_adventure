import assert from "node:assert/strict";
import test from "node:test";
import * as contact from "../src/contact.js";
import * as candidatesModule from "../src/grapple-candidates.js";
import { cell, example, lookout } from "../src/hull.js";
import { anchor, createState, deckLocal, hooks, install } from "../src/sim.js";
import { chooseTarget } from "../src/targeting.js";
import { PerspectiveCamera, Vector3 } from "../vendor/three.core.min.js";

const { grappleCandidates, lineOfSight, sightEye } = candidatesModule;

// Line of sight from the character's eyes to a grapple ring, against the same
// headless geometry the sim collides with: island faces and the ship's collider
// spheres. Reach and input direction are still measured from the chest.

function cameraAt(position, target) {
  const camera = new PerspectiveCamera(74, 16 / 9, 0.035, 500);
  camera.position.copy(position);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  return camera;
}
// Stand the player so the eyes sit at a given world point.
function eyesAt(state, x, y, z) {
  const height = sightEye(state.player).y - state.player.pos.y;
  state.player.pos.set(x, y - height, z);
  state.player.grounded = false;
  return sightEye(state.player);
}
const still = { x: 0, z: 0 };

test("a clear shot from the deck sees both starter rings", () => {
  const s = createState();
  const eye = sightEye(s.player);
  for (const i of [0, 1]) {
    const ring = anchor(s.ship, i);
    assert.equal(lineOfSight(s.ship, eye, ring), true);
    const c = grappleCandidates(s, cameraAt(eye, ring), still);
    assert.equal(c[i].visible, true);
    assert.equal(chooseTarget({ candidates: c }), i);
  }
});

test("an island between the eye and the ring blocks it", () => {
  const s = createState();
  // Put ring 0 behind the practice island (1, 0, 12) and the eye in front of it,
  // both at y = -1, so the segment runs through the island's cliffs.
  s.ship.pos.set(1, -1, 17).sub(hooks[0]);
  const eye = eyesAt(s, 1, -1, 7);
  const ring = anchor(s.ship, 0);
  assert.ok(ring.distanceTo(new Vector3(1, -1, 17)) < 1e-9);
  const c = grappleCandidates(s, cameraAt(eye, ring), still);
  assert.ok(Math.abs(c[0].screen.x) < 1e-6); // dead centre of the view ...
  assert.equal(c[0].visible, false); // ... but hidden behind rock
  assert.equal(chooseTarget({ candidates: c }), null);
  assert.equal(lineOfSight(s.ship, eye, ring), false);
});

test("the mast between the eye and the ring blocks it", () => {
  const s = createState();
  // Ring 1 sits at (1, 3.4, -2.7). An eye mirrored through the mast at
  // (-1, 3.4, 2.7) looks straight through the mast column at y 3.4.
  const eye = eyesAt(s, -1, 3.4, 2.7);
  const ring = anchor(s.ship, 1);
  const c = grappleCandidates(s, cameraAt(eye, ring), still);
  assert.equal(c[1].visible, false);
  assert.notEqual(chooseTarget({ candidates: c }), 1);
  assert.equal(lineOfSight(s.ship, eye, ring), false);
});

test("the hull test follows the ship's pose", () => {
  const s = createState();
  s.ship.pos.set(5, 2, -3);
  s.ship.yaw = 0.7;
  s.ship.bank = 0.1;
  // The same mirrored shot as above, expressed in the moved ship's frame.
  const local = (x, y, z) =>
    new Vector3(x, y, z)
      .applyAxisAngle(new Vector3(1, 0, 0), s.ship.bank)
      .applyAxisAngle(new Vector3(0, 1, 0), s.ship.yaw)
      .add(s.ship.pos);
  const eye = local(-1, 3.4, 2.7);
  assert.ok(deckLocal(s.ship, eye).distanceTo(new Vector3(-1, 3.4, 2.7)) < 1e-9);
  assert.equal(lineOfSight(s.ship, eye, anchor(s.ship, 1)), false);
  assert.equal(lineOfSight(s.ship, local(-4, 1, 1), anchor(s.ship, 1)), true);
});

test("a line grazing just outside a mast sphere is clear, just inside is blocked", () => {
  const s = createState();
  // Starter mast spheres sit at (0, 3.5, 0) with radius 0.3, and so on up the mast.
  assert.equal(lineOfSight(s.ship, new Vector3(-2, 3.5, 0.31), new Vector3(2, 3.5, 0.31)), true);
  assert.equal(lineOfSight(s.ship, new Vector3(-2, 3.5, 0.29), new Vector3(2, 3.5, 0.29)), false);
});

test("a custom ring is not hidden by its own yard", () => {
  const s = createState();
  install(s, example(false), true);
  const ring = anchor(s.ship, 0);
  // The ring at the yard tip sits inside the yard's own collider sphere.
  const inside = contact
    .buildColliders(s.ship)
    .some((c) => c.part === cell(1, 0) && c.local.distanceTo(deckLocal(s.ship, ring)) < c.r);
  assert.ok(inside);
  const eye = sightEye(s.player); // standing at the helm station after the refit
  assert.equal(lineOfSight(s.ship, eye, ring), true);
  assert.equal(grappleCandidates(s, cameraAt(eye, ring), still)[0].visible, true);
});

test("an eye within the end-cap tolerance of the ring always sees it", () => {
  const s = createState();
  install(s, example(false), true);
  const ring = anchor(s.ship, 0);
  // 0.2 m from the ring, on the far side of the yard sphere's centre.
  const eye = ring.clone().add(new Vector3(0, 0, -0.2));
  assert.equal(lineOfSight(s.ship, eye, ring), true);
});

test("a collider the eye stands inside does not hide anything", () => {
  const s = createState();
  // Standing in the starter mast column: the eye is inside the sphere at (0, 3.5, 0).
  const eye = new Vector3(0.1, 3.5, 0);
  assert.equal(lineOfSight(s.ship, eye, anchor(s.ship, 0)), true);
});

test("line of sight is deterministic and leaves its arguments untouched", () => {
  const s = createState();
  const eye = new Vector3(-1, 3.4, 2.7);
  const ring = anchor(s.ship, 1);
  const before = JSON.stringify([s.ship, eye, ring]);
  const first = lineOfSight(s.ship, eye, ring);
  assert.equal(lineOfSight(s.ship, eye, ring), first);
  assert.equal(lineOfSight(s.ship, eye, ring, contact.buildColliders(s.ship)), first);
  assert.equal(JSON.stringify([s.ship, eye, ring]), before);
});

// Every collider type the open segment from `from` to `to` crosses, skipping
// spheres that contain either end. A sail's yard spheres are reported as "yard"
// and its mast column as "mast", so a test can tell the two apart.
function crossed(ship, from, to) {
  const start = deckLocal(ship, from);
  const end = deckLocal(ship, to);
  const types = new Set();
  for (const { part, local, r } of contact.buildColliders(ship)) {
    if (local.distanceTo(start) < r || local.distanceTo(end) < r) continue;
    const span = end.clone().sub(start);
    const t = Math.min(1, Math.max(0, local.clone().sub(start).dot(span) / span.lengthSq()));
    if (start.clone().addScaledVector(span, t).distanceTo(local) >= r) continue;
    const p = ship.parts[part];
    if (p?.type === "sail") types.add(Math.abs(local.y - p.y - 3.6) < 1e-9 ? "yard" : "mast");
    else types.add(p?.type ?? part);
  }
  return types;
}

const steps = (from, to, by) =>
  Array.from({ length: Math.round((to - from) / by) + 1 }, (_, i) => from + i * by);

// Stand on every grid point of the deck and count the points that see each ring.
// A ring may be hidden only where a real part is in the way, never by its own
// yard. Where each lost point comes from:
//   starter: the mast stands between the point and the ring.
//   example(false): the points in the mast's own row (x = 1), whose sight line
//     runs up through the mast, including the point inside the mast itself.
//   example(true): the same row, plus (0.5, -2.25) and (1.5, -2.25) for ring 0
//     (mirrored for ring 1): from the far corners the line passes 0.23 m from
//     the mast's axis, inside its 0.29 m collider (the drawn mast is 0.1 m).
//   lookout(): example(true)'s points, plus points under the raised deck at
//     x >= 2 where its tiles, risers, hatch rim, ladder, ramp or stairs block.
for (const [name, parts, xs, zs, seen, allowed] of [
  ["starter", null, steps(-4.5, 4, 0.5), steps(-1.5, 1.5, 0.5), [119, 121], ["mast"]],
  [
    "example(false)",
    example(false),
    steps(-3, 3, 0.5),
    steps(-1.25, 1.25, 0.25),
    [137, 137],
    ["mast"],
  ],
  [
    "example(true)",
    example(true),
    steps(-3, 3, 0.5),
    steps(-2.25, 2.25, 0.25),
    [235, 235],
    ["mast"],
  ],
  [
    "lookout()",
    lookout(),
    steps(-3, 3, 0.5),
    steps(-2.25, 2.25, 0.25),
    [199, 201],
    ["mast", "tile", "riser", "hatch", "ladder", "ramp", "stairs"],
  ],
]) {
  test(`${name}: from across the deck a ring is hidden only by a real part`, () => {
    const s = createState();
    if (parts) install(s, parts, true);
    assert.equal(s.ship.yaw, 0);
    assert.equal(s.ship.bank, 0);
    for (const id of [0, 1]) {
      const ring = anchor(s.ship, id);
      let count = 0;
      for (const x of xs)
        for (const z of zs) {
          s.player.pos.set(s.ship.pos.x + x, s.ship.pos.y, s.ship.pos.z + z);
          const eye = sightEye(s.player);
          if (lineOfSight(s.ship, eye, ring)) {
            count++;
            continue;
          }
          const blockers = [...crossed(s.ship, eye, ring)].filter((t) => t !== "yard");
          assert.ok(blockers.length, `ring ${id} from (${x}, ${z}) is hidden by its yard alone`);
          for (const t of blockers)
            assert.ok(allowed.includes(t), `ring ${id} from (${x}, ${z}): ${t}`);
        }
      assert.equal(count, seen[id], `ring ${id}`);
    }
  });
}
