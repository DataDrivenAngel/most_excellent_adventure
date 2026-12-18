import assert from "node:assert/strict";
import test from "node:test";
import { grappleTargetScores } from "../src/diagnostics.js";
import { grappleCandidates } from "../src/grapple-candidates.js";
import { anchor, chest, createState } from "../src/sim.js";
import { AIM_CONE_DEGREES, chooseTarget, MAX_RANGE } from "../src/targeting.js";
import { PerspectiveCamera, Vector3 } from "../vendor/three.core.min.js";

// The playground's grapple readout must show exactly what the game picks: the
// same candidates and the same aim rule (chooseTarget). Headless.

function cameraAt(position, target) {
  const camera = new PerspectiveCamera(74, 16 / 9, 0.035, 500);
  camera.position.copy(position);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  return camera;
}
const eyeOf = (state) => state.player.pos.clone().add(new Vector3(0, chest, 0));

// Aim at ring 0, ring 1, the bisector between them, and away from both.
function views(state) {
  const eye = eyeOf(state);
  const [a, b] = [anchor(state.ship, 0), anchor(state.ship, 1)];
  const mid = a.clone().sub(eye).normalize().add(b.clone().sub(eye).normalize()).add(eye);
  const away = eye.clone().multiplyScalar(2).sub(a);
  return {
    ring0: cameraAt(eye, a),
    ring1: cameraAt(eye, b),
    mid: cameraAt(eye, mid),
    away: cameraAt(eye, away),
  };
}

test("one finite, labelled entry per ring", () => {
  const s = createState();
  const scores = grappleTargetScores(s, views(s).ring0);
  assert.equal(scores.length, 2);
  for (const entry of scores) {
    assert.ok(entry.anchor instanceof Vector3);
    assert.ok(entry.anchor.distanceTo(anchor(s.ship, entry.id)) < 1e-12);
    assert.ok(Number.isFinite(entry.offAim), `offAim ${entry.offAim}`);
    assert.equal(typeof entry.label, "string");
    assert.ok(entry.label.length > 0);
  }
  assert.deepEqual(scores.map((e) => e.id).sort(), [0, 1]);
});

test("the first entry is the game's pick, flagged, and the list is ordered", () => {
  const s = createState();
  const input = { x: 0, z: -1 };
  for (const [name, camera] of Object.entries(views(s))) {
    const scores = grappleTargetScores(s, camera, { input });
    const pick = chooseTarget({ candidates: grappleCandidates(s, camera, input) });
    const flagged = scores.filter((e) => e.picked).map((e) => e.id);
    assert.deepEqual(flagged, pick === null ? [] : [pick], name);
    if (pick !== null) assert.equal(scores[0].id, pick, name);
    // Eligible entries come first, each group nearest the aim first.
    for (let i = 1; i < scores.length; i++) {
      const [prev, next] = [scores[i - 1], scores[i]];
      assert.ok(prev.eligible || !next.eligible, `${name}: eligibility order`);
      if (prev.eligible === next.eligible)
        assert.ok(prev.offAim <= next.offAim, `${name}: aim order`);
    }
  }
  // Looking straight at a ring picks it; between the two picks neither.
  assert.equal(grappleTargetScores(s, views(s).ring0)[0].picked, true);
  assert.equal(grappleTargetScores(s, views(s).ring1)[0].id, 1);
  assert.ok(grappleTargetScores(s, views(s).mid).every((e) => !e.picked));
});

test("each entry shows the gates chooseTarget applies", () => {
  const s = createState();
  const input = { x: 1, z: 0 };
  for (const camera of Object.values(views(s))) {
    const candidates = grappleCandidates(s, camera, input);
    for (const entry of grappleTargetScores(s, camera, { input })) {
      const c = candidates.find((x) => x.id === entry.id);
      for (const key of ["align", "inputDir", "distance", "inView", "inSight", "visible"])
        assert.equal(entry[key], c[key], key);
      const degrees = (Math.acos(Math.min(1, Math.max(-1, c.align))) * 180) / Math.PI;
      assert.ok(Math.abs(entry.offAim - degrees) < 1e-9);
      assert.equal(entry.inCone, degrees <= AIM_CONE_DEGREES + 1e-9);
      assert.equal(entry.eligible, c.visible && c.distance <= MAX_RANGE && entry.inCone);
      // An entry is eligible exactly when chooseTarget would take it on its own.
      assert.equal(chooseTarget({ candidates: [c] }) === c.id, entry.eligible);
    }
  }
});

test("looking away, nothing is picked but every ring is still reported", () => {
  const s = createState();
  const scores = grappleTargetScores(s, views(s).away);
  assert.equal(scores.length, 2);
  assert.ok(scores.every((e) => !e.picked && !e.eligible && Number.isFinite(e.offAim)));
});

test("reading the scores leaves the state untouched", () => {
  const s = createState();
  const before = JSON.stringify(s);
  grappleTargetScores(s, views(s).ring1, { input: { x: 1, z: 0 } });
  assert.equal(JSON.stringify(s), before);
});
