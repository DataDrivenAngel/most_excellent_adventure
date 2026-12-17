import assert from "node:assert/strict";
import test from "node:test";
import { grappleCandidates, sightEye } from "../src/grapple-candidates.js";
import { anchor, createState, hooks } from "../src/sim.js";
import * as targeting from "../src/targeting.js";
import { PerspectiveCamera, Vector3 } from "../vendor/three.core.min.js";

const { AIM_CONE_DEGREES, MAX_RANGE, chooseTarget } = targeting;
const cosOf = (degrees) => Math.cos((degrees * Math.PI) / 180);
const cone = cosOf(AIM_CONE_DEGREES ?? Number.NaN);

// The rule behind the grapple button: one pure function the game feeds with this
// frame's ring candidates and the surface under the reticle. A ring is a target
// only while the camera is aimed at it, inside a narrow cone; otherwise the
// surface in reach, otherwise nothing.

function ring(id, over = {}) {
  return { id, align: 0.5, inputDir: 0, distance: 5, visible: true, ...over };
}
const surface = (distance = 3) => ({ target: { fixed: { x: 1, y: 2, z: 3 } }, distance });

function cameraAt(position, target) {
  const camera = new PerspectiveCamera(74, 16 / 9, 0.035, 500);
  camera.position.copy(position);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  return camera;
}
function eyesAt(state, x, y, z) {
  const height = sightEye(state.player).y - state.player.pos.y;
  state.player.pos.set(x, y - height, z);
  state.player.grounded = false;
  return sightEye(state.player);
}

test("thresholds are exported numbers: an 8 degree aim cone and 24 m reach", () => {
  assert.equal(typeof chooseTarget, "function");
  assert.equal(AIM_CONE_DEGREES, 8);
  assert.equal(MAX_RANGE, 24);
  assert.equal("RING_AIM" in targeting, false); // one exported cone constant, in degrees
});

// The camera at the player's eyes, turned `degrees` off ring `id`.
function offRing(state, id, degrees) {
  const eye = sightEye(state.player);
  const toward = anchor(state.ship, id).sub(eye).normalize();
  const axis = toward
    .clone()
    .cross(new Vector3(0, 1, 0))
    .normalize();
  const look = toward.applyAxisAngle(axis, (degrees * Math.PI) / 180);
  return cameraAt(eye, eye.clone().add(look));
}

test("15 degrees off a ring gives the surface or nothing, 5 degrees gives the ring", () => {
  const s = createState();
  const wide = grappleCandidates(s, offRing(s, 0, 15), { x: 0, z: 0 });
  assert.equal(wide[0].visible, true); // on screen and in sight, just not aimed at
  assert.ok(Math.abs(wide[0].align - cosOf(15)) < 1e-9);
  assert.deepEqual(chooseTarget({ candidates: wide, surfaceHit: surface() }), {
    fixed: { x: 1, y: 2, z: 3 },
  });
  assert.equal(chooseTarget({ candidates: wide }), null);
  // Pushing toward the ring does not make it eligible.
  const pushed = wide.map((c) => ({ ...c, inputDir: 1 }));
  assert.equal(chooseTarget({ candidates: pushed }), null);
  const near = grappleCandidates(s, offRing(s, 0, 5), { x: 0, z: 0 });
  assert.equal(chooseTarget({ candidates: near, surfaceHit: surface() }), 0);
});

test("a ring behind the player is never chosen", () => {
  const s = createState();
  const behind = grappleCandidates(s, offRing(s, 0, 180), { x: 0, z: 0 });
  assert.equal(behind[0].visible, false);
  assert.equal(chooseTarget({ candidates: behind }), null);
  // Even a record that claims to be visible needs the aim.
  assert.equal(chooseTarget({ candidates: [ring(0, { align: -1, inputDir: 1 })] }), null);
});

test("with both rings in the cone the better aligned wins; input only breaks an exact tie", () => {
  const a = ring(0, { align: cosOf(3), inputDir: 1, distance: 2 });
  const b = ring(1, { align: cosOf(2), inputDir: -1, distance: 20 });
  assert.equal(chooseTarget({ candidates: [a, b] }), 1);
  assert.equal(chooseTarget({ candidates: [b, a] }), 1);
  const tieA = ring(0, { align: cosOf(4), inputDir: 0.2 });
  const tieB = ring(1, { align: cosOf(4), inputDir: 0.9 });
  assert.equal(chooseTarget({ candidates: [tieA, tieB] }), 1);
  assert.equal(chooseTarget({ candidates: [tieB, tieA] }), 1);
  // A full tie keeps list order, the same way every time.
  const same = [ring(0, { align: cosOf(4) }), ring(1, { align: cosOf(4) })];
  assert.equal(chooseTarget({ candidates: same }), 0);
});

test("only visible, in-reach rings count, however well aimed", () => {
  const hidden = ring(0, { align: 1, visible: false });
  const far = ring(1, { align: 1, distance: MAX_RANGE + 0.01 });
  assert.equal(chooseTarget({ candidates: [hidden, far] }), null);
  assert.deepEqual(chooseTarget({ candidates: [hidden, far], surfaceHit: surface() }), {
    fixed: { x: 1, y: 2, z: 3 },
  });
  // An occluded ring dead ahead does not hide the surface from a visible ring
  // that is only roughly in view.
  const side = ring(2, { align: cosOf(AIM_CONE_DEGREES + 1) });
  assert.deepEqual(chooseTarget({ candidates: [hidden, side], surfaceHit: surface() }), {
    fixed: { x: 1, y: 2, z: 3 },
  });
});

test("a visible ring inside the cone beats the surface under the reticle", () => {
  const aimed = ring(0, { align: cone });
  assert.equal(chooseTarget({ candidates: [aimed], surfaceHit: surface() }), 0);
  const almost = ring(0, { align: cone - 1e-6 });
  assert.deepEqual(chooseTarget({ candidates: [almost], surfaceHit: surface() }), {
    fixed: { x: 1, y: 2, z: 3 },
  });
});

test("a surface counts only within rope reach", () => {
  assert.deepEqual(chooseTarget({ candidates: [], surfaceHit: surface(MAX_RANGE) }), {
    fixed: { x: 1, y: 2, z: 3 },
  });
  assert.equal(chooseTarget({ candidates: [], surfaceHit: surface(MAX_RANGE + 0.01) }), null);
  assert.equal(chooseTarget({ candidates: [], surfaceHit: surface(Number.NaN) }), null);
});

test("aiming at a ring behind the mast selects the mast under the reticle", () => {
  const s = createState();
  // The mirrored shot through the starter mast at y 3.4 onto ring 1.
  const eye = eyesAt(s, -1, 3.4, 2.7);
  const camera = cameraAt(eye, anchor(s.ship, 1));
  const candidates = grappleCandidates(s, camera, { x: 0, z: 0 });
  assert.ok(candidates[1].align > cone);
  assert.equal(candidates[1].visible, false);
  // The raycast's first hit on the drawn mast, in the starter hull's frame.
  const mast = { target: { local: { x: 0, y: 3.4, z: 0.1 } }, distance: 2.8 };
  assert.deepEqual(chooseTarget({ candidates, surfaceHit: mast }), {
    local: { x: 0, y: 3.4, z: 0.1 },
  });
});

test("aiming at a ring behind an island selects the island under the reticle", () => {
  const s = createState();
  s.ship.pos.set(1, -1, 17).sub(hooks[0]);
  const eye = eyesAt(s, 1, -1, 7);
  const candidates = grappleCandidates(s, cameraAt(eye, anchor(s.ship, 0)), { x: 0, z: 0 });
  assert.ok(candidates[0].align > cone);
  assert.equal(candidates[0].visible, false);
  const cliff = { target: { fixed: new Vector3(1, -1, 9.5) }, distance: 2.6 };
  assert.deepEqual(chooseTarget({ candidates, surfaceHit: cliff }), {
    fixed: { x: 1, y: -1, z: 9.5 },
  });
});

test("with nothing valid aimed at, the result is null, never an earlier pick", () => {
  const gone = [ring(0, { visible: false, align: 1 }), ring(1, { distance: 40, align: 1 })];
  const off = [ring(0), ring(1)]; // visible and in reach, but 60 degrees off aim
  for (const held of [0, 1, { fixed: { x: 1, y: 2, z: 3 } }, { local: { x: 0, y: 1, z: 0 } }]) {
    assert.equal(chooseTarget({ candidates: gone, held }), null);
    assert.equal(chooseTarget({ candidates: off, held }), null);
    assert.equal(chooseTarget({ candidates: gone, held, surfaceHit: surface(30) }), null);
    assert.equal(chooseTarget({ candidates: [], held, surfaceHit: null }), null);
  }
  assert.equal(chooseTarget({}), null);
});

test("the result is plain data, a copy the caller cannot move afterwards", () => {
  const hit = new Vector3(1.5, 2.5, 3.5);
  const local = { target: { local: hit, part: "c1", type: "tile" }, distance: 4 };
  const chosen = chooseTarget({ candidates: [], surfaceHit: local });
  assert.deepEqual(chosen, { local: { x: 1.5, y: 2.5, z: 3.5 }, part: "c1", type: "tile" });
  assert.equal(Object.getPrototypeOf(chosen.local), Object.prototype);
  assert.deepEqual(JSON.parse(JSON.stringify(chosen)), chosen);
  hit.set(9, 9, 9);
  local.target.part = "c2";
  assert.deepEqual(chosen, { local: { x: 1.5, y: 2.5, z: 3.5 }, part: "c1", type: "tile" });
  // A part-less hit carries no undefined keys.
  const bare = chooseTarget({
    surfaceHit: { target: { local: hit, part: undefined, type: undefined }, distance: 1 },
  });
  assert.deepEqual(Object.keys(bare), ["local"]);
  const fixed = chooseTarget({ surfaceHit: { target: { fixed: hit }, distance: 1 } });
  assert.equal(Object.getPrototypeOf(fixed.fixed), Object.prototype);
  assert.equal(Number.isInteger(chooseTarget({ candidates: [ring(1, { align: 1 })] })), true);
});
