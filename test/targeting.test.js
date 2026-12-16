import assert from "node:assert/strict";
import test from "node:test";
import { MAX_RANGE, pickTarget, STICKY, scoreCandidate } from "../src/targeting.js";

// A visible candidate dead ahead, close, no input unless set. Override per test.
function candidate(over = {}) {
  return { id: "a", align: 1, inputDir: 0, distance: 0, visible: true, ...over };
}

test("better camera alignment scores higher", () => {
  const ahead = scoreCandidate(candidate({ align: 1 }));
  const aside = scoreCandidate(candidate({ align: 0 }));
  const behind = scoreCandidate(candidate({ align: -1 }));
  assert.ok(ahead > aside);
  assert.ok(aside > behind);
});

test("input pointing at the candidate scores higher; pointing away does not hurt", () => {
  const base = scoreCandidate(candidate({ inputDir: 0 }));
  const toward = scoreCandidate(candidate({ inputDir: 1 }));
  const away = scoreCandidate(candidate({ inputDir: -1 }));
  assert.ok(toward > base);
  assert.equal(away, base); // negative input is clamped to zero
});

test("a nearer candidate scores higher", () => {
  const near = scoreCandidate(candidate({ distance: 2 }));
  const far = scoreCandidate(candidate({ distance: 20 }));
  assert.ok(near > far);
});

test("out of range or invisible cannot be chosen", () => {
  assert.equal(scoreCandidate(candidate({ distance: MAX_RANGE + 0.1 })), Number.NEGATIVE_INFINITY);
  assert.equal(scoreCandidate(candidate({ visible: false })), Number.NEGATIVE_INFINITY);
});

test("the held target keeps a rival within the hysteresis margin", () => {
  // Rival aims very slightly better than the held target, inside the sticky margin.
  const current = { id: 0, align: 0.9, inputDir: 0, distance: 5, visible: true };
  const rival = { id: 1, align: 0.9 + STICKY * 0.5, inputDir: 0, distance: 5, visible: true };
  assert.equal(pickTarget([current, rival], 0), 0);
});

test("a clearly better rival takes over from the held target", () => {
  const current = { id: 0, align: 0.2, inputDir: 0, distance: 5, visible: true };
  const rival = { id: 1, align: 0.9, inputDir: 0, distance: 5, visible: true };
  assert.equal(pickTarget([current, rival], 0), 1);
});

test("exact ties resolve to the first candidate, and the same way every time", () => {
  const a = { id: "a", align: 0.5, inputDir: 0, distance: 5, visible: true };
  const b = { id: "b", align: 0.5, inputDir: 0, distance: 5, visible: true };
  assert.equal(pickTarget([a, b], null), "a");
  assert.equal(pickTarget([a, b], null), "a");
  assert.equal(pickTarget([b, a], null), "b"); // order alone decides a tie
});

test("no visible candidate in reach yields no target", () => {
  const offscreen = { id: 0, align: 1, inputDir: 0, distance: 5, visible: false };
  const tooFar = { id: 1, align: 1, inputDir: 0, distance: MAX_RANGE + 5, visible: true };
  assert.equal(pickTarget([offscreen, tooFar], null), null);
  assert.equal(pickTarget([], 0), null);
});

test("hysteresis does not resurrect an invisible held target", () => {
  const held = { id: 0, align: 1, inputDir: 0, distance: 5, visible: false };
  const other = { id: 1, align: 0.3, inputDir: 0, distance: 5, visible: true };
  assert.equal(pickTarget([held, other], 0), 1);
});
