import assert from "node:assert/strict";
import test from "node:test";
import { grappleTargetScores } from "../src/diagnostics.js";
import { grappleCandidates } from "../src/grapple-candidates.js";
import { anchor, chest, createState } from "../src/sim.js";
import { pickTarget, STICKY, scoreCandidate } from "../src/targeting.js";
import { PerspectiveCamera, Vector3 } from "../vendor/three.core.min.js";

// The playground's grapple-score readout must show exactly what the game picks:
// the same candidates, the same scoring and the same hysteresis. Headless.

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

test("scores are non-empty, finite and labelled, one per ring", () => {
  const s = createState();
  const scores = grappleTargetScores(s, views(s).ring0);
  assert.equal(scores.length, 2);
  for (const entry of scores) {
    assert.ok(entry.anchor instanceof Vector3);
    assert.ok(entry.anchor.distanceTo(anchor(s.ship, entry.id)) < 1e-12);
    assert.ok(Number.isFinite(entry.score), `score ${entry.score}`);
    assert.equal(typeof entry.label, "string");
    assert.ok(entry.label.length > 0);
  }
  assert.deepEqual(scores.map((e) => e.id).sort(), [0, 1]);
});

test("the first entry is the game's pick, flagged, and the list is ordered", () => {
  const s = createState();
  const input = { x: 0, z: -1 };
  for (const [name, camera] of Object.entries(views(s))) {
    for (const held of [null, 0, 1]) {
      const scores = grappleTargetScores(s, camera, { input, held });
      const pick = pickTarget(grappleCandidates(s, camera, input), held);
      const flagged = scores.filter((e) => e.picked).map((e) => e.id);
      assert.deepEqual(flagged, pick === null ? [] : [pick], `${name} held ${held}`);
      if (pick !== null) assert.equal(scores[0].id, pick, `${name} held ${held}`);
      // Eligible entries come first, each group by descending score.
      for (let i = 1; i < scores.length; i++) {
        const [prev, next] = [scores[i - 1], scores[i]];
        assert.ok(prev.eligible || !next.eligible, `${name}: eligibility order`);
        if (prev.eligible === next.eligible)
          assert.ok(prev.score >= next.score, `${name}: score order`);
      }
    }
  }
});

test("the breakdown adds up to the score pickTarget compares", () => {
  const s = createState();
  const camera = views(s).mid;
  const input = { x: 1, z: 0 };
  const scores = grappleTargetScores(s, camera, { input, held: 1 });
  const candidates = grappleCandidates(s, camera, input);
  assert.equal(scores.length, 2);
  for (const entry of scores) {
    const { align, input: push, distance } = entry.terms;
    assert.ok([align, push, distance].every(Number.isFinite));
    assert.ok(Math.abs(entry.score - (align + push + distance + entry.sticky)) < 1e-12);
    assert.equal(entry.sticky, entry.id === 1 && entry.eligible ? STICKY : 0);
    const c = candidates.find((x) => x.id === entry.id);
    assert.equal(entry.eligible, scoreCandidate(c) !== Number.NEGATIVE_INFINITY);
    if (entry.eligible) assert.ok(Math.abs(entry.score - entry.sticky - scoreCandidate(c)) < 1e-12);
    for (const key of ["align", "inputDir", "distance", "inView", "inSight", "visible"])
      assert.equal(entry[key], c[key], key);
  }
});

test("looking away, nothing is picked but every ring is still reported", () => {
  const s = createState();
  const scores = grappleTargetScores(s, views(s).away);
  assert.equal(scores.length, 2);
  assert.ok(scores.every((e) => !e.picked && !e.eligible && Number.isFinite(e.score)));
});

test("reading the scores leaves the state untouched", () => {
  const s = createState();
  const before = JSON.stringify(s);
  grappleTargetScores(s, views(s).ring1, { input: { x: 1, z: 0 }, held: 0 });
  assert.equal(JSON.stringify(s), before);
});
