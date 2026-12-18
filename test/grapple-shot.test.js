import assert from "node:assert/strict";
import test from "node:test";
import { DT } from "../src/sim.js";
import { MAX_RANGE } from "../src/targeting.js";
import { Vector3 } from "../vendor/three.module.min.js";

const shot = await import("../src/grapple-shot.js").catch(() => ({}));

// The grapple hook's flight from the hand to the anchor, drawn only: plain
// numbers in, plain points out, no clock and no state. The module loads softly,
// so each test fails on its own assertion while it is missing.

const SEGMENTS = 12;
const DISTANCES = [0.4, 3, 8, 12.5, 20, MAX_RANGE, 60];

function buffer() {
  return Array.from({ length: SEGMENTS + 1 }, () => ({ x: 0, y: 0, z: 0 }));
}

const hand = { x: 0.3, y: 1.4, z: -0.2 };
const anchor = { x: 9.1, y: 6.2, z: -14.7 };

function along(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

function gap(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

// Distance from p to the line through a and b.
function offLine(p, a, b) {
  const d = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize();
  const v = new Vector3(p.x - a.x, p.y - a.y, p.z - a.z);
  return v.sub(d.multiplyScalar(v.dot(d))).length();
}

test("the hook flies at a named speed between a shortest and a longest flight", () => {
  assert.ok(shot.HOOK_SPEED >= 120 && shot.HOOK_SPEED <= 200, `speed ${shot.HOOK_SPEED}`);
  assert.ok(shot.MIN_FLIGHT > 0 && shot.MIN_FLIGHT < shot.MAX_FLIGHT);
  assert.equal(shot.flightTime(1), shot.MIN_FLIGHT, "a short shot still shows");
  assert.equal(shot.flightTime(1000), shot.MAX_FLIGHT, "a long shot is capped");
  assert.equal(shot.flightTime(20), 20 / shot.HOOK_SPEED);
  const full = shot.flightTime(MAX_RANGE);
  assert.ok(full <= shot.MAX_FLIGHT, `full range ${full}`);
  assert.ok(full >= 3 * DT, "a full-range shot lasts three 60 Hz frames at least");
  assert.ok(shot.MIN_FLIGHT >= 3 * DT, "every shot lasts three 60 Hz frames at least");
});

test("progress stays in 0 to 1 and never decreases", () => {
  for (const d of DISTANCES) {
    let last = 0;
    for (let i = 0; i <= 300; i++) {
      const f = shot.shotProgress(i * 0.001, d);
      assert.ok(f >= 0 && f <= 1, `d ${d} t ${i} f ${f}`);
      assert.ok(f >= last, `d ${d} decreased at ${i}`);
      last = f;
    }
    assert.equal(shot.shotProgress(0, d), 0, "the hook starts at the hand");
  }
});

test("the hook lands exactly at the landing time and stays landed", () => {
  for (const d of DISTANCES) {
    const time = shot.flightTime(d);
    assert.ok(shot.shotProgress(time * 0.999, d) < 1, `d ${d} lands early`);
    assert.equal(shot.shotProgress(time, d), 1, `d ${d}`);
    assert.equal(shot.shotProgress(time + 1e-9, d), 1);
    assert.equal(shot.shotProgress(time * 10, d), 1);
    assert.equal(shot.shotProgress(Number.POSITIVE_INFINITY, d), 1);
  }
  assert.ok(Math.abs(shot.shotProgress(shot.flightTime(20) / 2, 20) - 0.5) < 1e-12);
});

test("a broken input draws the settled rope", () => {
  for (const d of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, undefined])
    assert.equal(shot.shotProgress(0.01, d), 1, `distance ${d}`);
  for (const t of [-0.01, -1e9, Number.NaN, undefined])
    assert.equal(shot.shotProgress(t, 10), 1, `elapsed ${t}`);
});

test("in flight the cord runs from the hand to the hook on the line to the anchor", () => {
  for (const f of [0, 0.1, 0.5, 0.8, 0.99, 1]) {
    const out = buffer();
    const points = shot.shotRope(hand, anchor, f, out);
    assert.equal(points, out, "it writes into the caller's array");
    const hook = along(hand, anchor, f);
    assert.deepEqual(out[0], hand, "the first point is at the hand");
    assert.ok(gap(out[SEGMENTS], hook) < 1e-12, `f ${f}: the last point is the hook`);
    assert.ok(offLine(out[SEGMENTS], hand, anchor) < 1e-9, "the hook is on the line");
    for (const p of out) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
      // Taut: any ripple is a small part of the cord flown out so far.
      assert.ok(offLine(p, hand, anchor) <= 0.1 * gap(hand, hook) + 1e-12, `f ${f}`);
    }
  }
});

test("the ripple dies out as the hook lands", () => {
  const bend = (f) => {
    const out = shot.shotRope(hand, anchor, f, buffer());
    return Math.max(...out.map((p) => offLine(p, hand, anchor)));
  };
  assert.ok(bend(0.95) < bend(0.5) || bend(0.5) === 0);
  assert.ok(bend(1) < 1e-9, "a landed hook pulls the cord straight");
});

test("a zero-length shot draws finite points at the hand", () => {
  for (const f of [0, 0.5, 1]) {
    const out = shot.shotRope(hand, { ...hand }, f, buffer());
    for (const p of out) assert.deepEqual(p, hand);
  }
});

test("the settled rope follows the sag rule from the anchor to the hand", () => {
  const cases = [
    [anchor, hand, 25],
    [anchor, hand, 5],
    [hand, hand, 2],
  ];
  for (const [a, h, length] of cases) {
    const out = buffer();
    assert.equal(shot.settledRope(a, h, length, out), out);
    // The rule game.js has drawn since the first grapple, with three's own math.
    const point = new Vector3(a.x, a.y, a.z);
    const end = new Vector3(h.x, h.y, h.z);
    const sag = Math.max(0, length - end.distanceTo(point)) * 0.5;
    assert.deepEqual(out[0], a);
    for (let i = 0; i < SEGMENTS; i++) {
      const t = (i + 1) / SEGMENTS;
      const next = point.clone().lerp(end, t);
      next.y -= 4 * t * (1 - t) * sag;
      assert.deepEqual(out[i + 1], { x: next.x, y: next.y, z: next.z }, `point ${i + 1}`);
    }
  }
});
