import assert from "node:assert/strict";
import test from "node:test";
import { grappleCandidates, sightEye } from "../src/grapple-candidates.js";
import { anchor, createState, hooks } from "../src/sim.js";
import * as targeting from "../src/targeting.js";
import { PerspectiveCamera, Vector3 } from "../vendor/three.core.min.js";

const { MAX_RANGE, RING_AIM, chooseTarget } = targeting;

// The ring-versus-surface rule behind F: one pure function the game feeds with
// this frame's ring candidates and the surface under the reticle.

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

test("thresholds are exported numbers", () => {
  assert.equal(typeof chooseTarget, "function");
  assert.ok(RING_AIM > 0.99 && RING_AIM < 1);
  assert.equal(MAX_RANGE, 24);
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
  const side = ring(2, { align: 0.9 });
  assert.deepEqual(chooseTarget({ candidates: [hidden, side], surfaceHit: surface() }), {
    fixed: { x: 1, y: 2, z: 3 },
  });
});

test("a visible ring aimed at beats the surface under the reticle", () => {
  const aimed = ring(0, { align: RING_AIM });
  assert.equal(chooseTarget({ candidates: [aimed], surfaceHit: surface() }), 0);
  const almost = ring(0, { align: RING_AIM - 1e-6 });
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
  assert.ok(candidates[1].align > RING_AIM);
  assert.equal(candidates[1].visible, false);
  // The raycast's first hit on the drawn mast, in the starter hull's frame.
  const mast = { target: { local: { x: 0, y: 3.4, z: 0.1 } }, distance: 2.8 };
  assert.deepEqual(chooseTarget({ candidates, held: 1, surfaceHit: mast }), {
    local: { x: 0, y: 3.4, z: 0.1 },
  });
});

test("aiming at a ring behind an island selects the island under the reticle", () => {
  const s = createState();
  s.ship.pos.set(1, -1, 17).sub(hooks[0]);
  const eye = eyesAt(s, 1, -1, 7);
  const candidates = grappleCandidates(s, cameraAt(eye, anchor(s.ship, 0)), { x: 0, z: 0 });
  assert.ok(candidates[0].align > RING_AIM);
  assert.equal(candidates[0].visible, false);
  const cliff = { target: { fixed: new Vector3(1, -1, 9.5) }, distance: 2.6 };
  assert.deepEqual(chooseTarget({ candidates, held: 0, surfaceHit: cliff }), {
    fixed: { x: 1, y: -1, z: 9.5 },
  });
});

test("with nothing valid aimed at, the result is null, never an earlier pick", () => {
  const gone = [ring(0, { visible: false }), ring(1, { distance: 40 })];
  for (const held of [0, 1, { fixed: { x: 1, y: 2, z: 3 } }, { local: { x: 0, y: 1, z: 0 } }]) {
    assert.equal(chooseTarget({ candidates: gone, held }), null);
    assert.equal(chooseTarget({ candidates: gone, held, surfaceHit: surface(30) }), null);
    assert.equal(chooseTarget({ candidates: [], held, surfaceHit: null }), null);
  }
  assert.equal(chooseTarget({}), null);
});

test("the held ring keeps its hysteresis against a marginally better ring", () => {
  const candidates = [ring(0, { align: 0.999 }), ring(1, { align: 0.998 })];
  assert.equal(chooseTarget({ candidates }), 0);
  assert.equal(chooseTarget({ candidates, held: 1, surfaceHit: surface() }), 1);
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
