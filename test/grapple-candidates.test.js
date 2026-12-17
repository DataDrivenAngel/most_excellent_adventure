import assert from "node:assert/strict";
import test from "node:test";
import * as candidatesModule from "../src/grapple-candidates.js";
import { cell, example } from "../src/hull.js";
import { anchor, chest, createState, install, toggleHelm } from "../src/sim.js";
import { pickTarget, scoreCandidate } from "../src/targeting.js";
import { PerspectiveCamera, Vector3 } from "../vendor/three.core.min.js";

const { grappleCandidates } = candidatesModule;

// Integration tests for the grapple ring candidates: a real createState() ship,
// real ring anchors and a headless three.js camera. No DOM, no renderer.

function cameraAt(position, target) {
  const camera = new PerspectiveCamera(74, 16 / 9, 0.035, 500);
  camera.position.copy(position);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  return camera;
}
const eyeOf = (state) => state.player.pos.clone().add(new Vector3(0, chest, 0));
const rings = (state) => [anchor(state.ship, 0), anchor(state.ship, 1)];
const still = { x: 0, z: 0 };
// The horizontal unit direction from the eye toward a point, as a world input.
function toward(eye, point, scale = 1) {
  const dx = point.x - eye.x;
  const dz = point.z - eye.z;
  const len = Math.hypot(dx, dz);
  return { x: (scale * dx) / len, z: (scale * dz) / len };
}

test("candidate distance is the true world distance from the eye to each ring", () => {
  const s = createState();
  const eye = eyeOf(s);
  const [ring0, ring1] = rings(s);
  const c = grappleCandidates(s, cameraAt(eye, ring0), still);
  assert.equal(c.length, 2);
  assert.ok(Math.abs(c[0].distance - ring0.distanceTo(eye)) < 1e-9, `got ${c[0].distance}`);
  assert.ok(Math.abs(c[1].distance - ring1.distanceTo(eye)) < 1e-9, `got ${c[1].distance}`);
});

test("candidate distance follows the ship when it moves away", () => {
  const s = createState();
  s.ship.pos.set(30, 2, -5);
  const eye = eyeOf(s);
  const [ring0, ring1] = rings(s);
  const c = grappleCandidates(s, cameraAt(eye, ring0), still);
  assert.ok(Math.abs(c[0].distance - ring0.distanceTo(eye)) < 1e-9, `got ${c[0].distance}`);
  assert.ok(Math.abs(c[1].distance - ring1.distanceTo(eye)) < 1e-9, `got ${c[1].distance}`);
  assert.ok(c[0].distance > 24);
  assert.equal(pickTarget(c, null), null); // out of reach, so nothing to pick
});

test("input direction is the cosine to the ring on the ground plane, sign and magnitude", () => {
  const s = createState();
  const eye = eyeOf(s);
  const [ring0] = rings(s);
  const camera = cameraAt(eye, ring0);
  const at = toward(eye, ring0);
  const away = { x: -at.x, z: -at.z };
  const across = { x: -at.z, z: at.x };
  const half = toward(eye, ring0, 0.5);
  const near = (v, want) => Math.abs(v - want) < 1e-9;
  assert.ok(near(grappleCandidates(s, camera, at)[0].inputDir, 1));
  assert.ok(near(grappleCandidates(s, camera, away)[0].inputDir, -1));
  assert.ok(near(grappleCandidates(s, camera, across)[0].inputDir, 0));
  assert.ok(near(grappleCandidates(s, camera, half)[0].inputDir, 1)); // a direction, not a speed
  assert.equal(grappleCandidates(s, camera, still)[0].inputDir, 0);
});

test("a ring is visible only inside the camera frustum", () => {
  const s = createState();
  const eye = eyeOf(s);
  const [ring0, ring1] = rings(s);
  const lookAway = eye.clone().multiplyScalar(2).sub(ring0);
  assert.deepEqual(
    grappleCandidates(s, cameraAt(eye, lookAway), still).map((c) => c.visible),
    [false, false],
  );
  assert.equal(grappleCandidates(s, cameraAt(eye, ring0), still)[0].visible, true);
  assert.equal(grappleCandidates(s, cameraAt(eye, ring1), still)[1].visible, true);
});

test("the screen point is the ring's projection, inside [-1, 1] when visible", () => {
  const s = createState();
  const eye = eyeOf(s);
  const [ring0] = rings(s);
  const camera = cameraAt(eye, ring0);
  const [c] = grappleCandidates(s, camera, still);
  const ndc = ring0.clone().project(camera);
  assert.ok(Math.abs(c.screen.x - ndc.x) < 1e-9 && Math.abs(c.screen.y - ndc.y) < 1e-9);
  assert.ok(Math.abs(c.screen.x) < 1e-6 && Math.abs(c.screen.y) < 1e-6); // dead centre
});

test("measuring candidates mutates neither the state, the camera nor the input", () => {
  const s = createState();
  const eye = eyeOf(s);
  const [ring0] = rings(s);
  const camera = cameraAt(eye, ring0);
  const input = toward(eye, ring0);
  const snapshot = () =>
    JSON.stringify({
      ship: s.ship,
      player: s.player,
      camera: [camera.position, camera.quaternion, camera.matrixWorld.elements],
      input,
    });
  const before = snapshot();
  grappleCandidates(s, camera, input);
  assert.equal(snapshot(), before);
});

test("pickTarget takes the ring the camera is aimed at", () => {
  const s = createState();
  const eye = eyeOf(s);
  const [ring0, ring1] = rings(s);
  assert.equal(pickTarget(grappleCandidates(s, cameraAt(eye, ring0), still), null), 0);
  assert.equal(pickTarget(grappleCandidates(s, cameraAt(eye, ring1), still), null), 1);
});

test("pickTarget refuses rings beyond rope reach even when aimed dead on", () => {
  const s = createState();
  s.player.pos.set(-30, 0, 0.95); // about 32 m from either ring
  s.player.grounded = false;
  const eye = eyeOf(s);
  const [ring0] = rings(s);
  const c = grappleCandidates(s, cameraAt(eye, ring0), still);
  assert.equal(c[0].visible, true);
  assert.equal(pickTarget(c, null), null);
});

test("with aim split evenly, the movement input decides the ring", () => {
  const s = createState();
  const eye = eyeOf(s);
  const [ring0, ring1] = rings(s);
  // Aim at the point whose direction bisects the two rings, so align is equal.
  const mid = ring0.clone().sub(eye).normalize().add(ring1.clone().sub(eye).normalize()).add(eye);
  const camera = cameraAt(eye, mid);
  const c = grappleCandidates(s, camera, still);
  assert.ok(Math.abs(c[0].align - c[1].align) < 1e-9);
  assert.equal(pickTarget(grappleCandidates(s, camera, toward(eye, ring0)), null), 0);
  assert.equal(pickTarget(grappleCandidates(s, camera, toward(eye, ring1)), null), 1);
});

test("the held ring keeps the pick against a marginally better aim", () => {
  const s = createState();
  const eye = eyeOf(s);
  const [ring0, ring1] = rings(s);
  const mid = ring0.clone().sub(eye).normalize().add(ring1.clone().sub(eye).normalize()).add(eye);
  // Lean the aim 1 % of the way from the bisector toward ring 0.
  const target = mid.clone().lerp(ring0, 0.01);
  const c = grappleCandidates(s, cameraAt(eye, target), still);
  assert.equal(pickTarget(c, null), 0);
  assert.equal(pickTarget(c, 1), 1);
});

test("no ring is visible from the helm", () => {
  const s = createState();
  toggleHelm(s);
  const eye = eyeOf(s);
  const [ring0] = rings(s);
  const c = grappleCandidates(s, cameraAt(eye, ring0), still);
  assert.deepEqual(
    c.map((r) => r.visible),
    [false, false],
  );
  assert.equal(pickTarget(c, null), null);
});

test("a custom hull with its sail gone has no ring candidates and does not throw", () => {
  const s = createState();
  install(s, example(false), true);
  delete s.ship.parts[cell(1, 0)]; // the sail module of the example hull
  const eye = eyeOf(s);
  const camera = cameraAt(eye, eye.clone().add(new Vector3(1, 1, 0)));
  const c = grappleCandidates(s, camera, still);
  assert.equal(c.length, 2);
  assert.deepEqual(
    c.map((r) => r.visible),
    [false, false],
  );
  assert.equal(pickTarget(c, 0), null);
});

test("huge input components are clamped to a direction, never NaN", () => {
  const s = createState();
  const eye = eyeOf(s);
  const camera = cameraAt(eye, rings(s)[0]);
  for (const sign of [1, -1]) {
    const huge = grappleCandidates(s, camera, { x: sign * 1e308, z: sign * 1e308 });
    const unit = grappleCandidates(s, camera, { x: sign, z: sign });
    for (const id of [0, 1]) {
      assert.ok(Number.isFinite(huge[id].inputDir), `ring ${id} sign ${sign}`);
      assert.equal(huge[id].inputDir, unit[id].inputDir);
      assert.ok(Number.isFinite(scoreCandidate(huge[id])));
    }
  }
  const lopsided = grappleCandidates(s, camera, { x: 1e308, z: 0.5 });
  assert.deepEqual(
    lopsided.map((c) => c.inputDir),
    grappleCandidates(s, camera, { x: 1, z: 0.5 }).map((c) => c.inputDir),
  );
});
