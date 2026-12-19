import assert from "node:assert/strict";
import test from "node:test";
import { createState, sanitizeCommand, step, toggleHelm } from "../src/sim.js";

// The command boundary is authoritative: a forged or corrupt input must not
// drive the ship faster than honest input or push any position to a non-finite
// value it can never recover from.
test("over-range helm input is clamped to the honest maximum", () => {
  const hack = createState();
  const honest = createState();
  toggleHelm(hack);
  toggleHelm(honest);
  for (let i = 0; i < 120; i++) {
    step(hack, { thrust: 50, steer: -40 });
    step(honest, { thrust: 1, steer: -1 });
  }
  // A thrust of 50 and steer of -40 reach exactly the same pose as 1 and -1.
  assert.ok(Number.isFinite(hack.ship.pos.x));
  assert.ok(hack.ship.pos.distanceTo(honest.ship.pos) < 1e-9);
  // The run actually moved the ship, so the comparison is meaningful.
  assert.ok(honest.ship.pos.distanceTo(createState().ship.pos) > 1);
});

test("a non-finite helm input cannot brick the ship position", () => {
  const s = createState();
  toggleHelm(s);
  step(s, { thrust: Number.NaN, steer: Number.POSITIVE_INFINITY, lift: Number.NaN });
  for (let i = 0; i < 10; i++) step(s, { thrust: 1 });
  assert.ok(
    Number.isFinite(s.ship.pos.x) && Number.isFinite(s.ship.pos.y) && Number.isFinite(s.ship.pos.z),
  );
});

test("a non-finite walking input cannot brick the player position", () => {
  const w = createState();
  step(w, { x: Number.NaN, z: Number.POSITIVE_INFINITY });
  assert.ok(Number.isFinite(w.player.pos.x) && Number.isFinite(w.player.pos.z));
});

test("a null, missing or non-object command reads as neutral, never throws", () => {
  const rest = createState();
  // Baseline: one neutral tick from an explicit empty command.
  step(rest, {});

  for (const bad of [null, undefined, 5, "go", true]) {
    const s = createState();
    assert.doesNotThrow(() => step(s, bad), `step rejected ${String(bad)} by throwing`);
    // A malformed command behaves exactly like a neutral one.
    assert.deepEqual(s.player.pos.toArray(), rest.player.pos.toArray());
    assert.ok(Number.isFinite(s.ship.pos.x));
  }
});

// Field-by-field contract of the authoritative sanitizer. These pin each
// field's clamp independently so a change to one cannot silently loosen another.
const NEUTRAL = { x: 0, z: 0, jump: false, sprint: false, thrust: 0, steer: 0, lift: 0, reel: 0 };

test("sanitizeCommand maps null and non-object input to a neutral command", () => {
  for (const bad of [null, undefined, 5, "go", true, []]) {
    assert.deepEqual(sanitizeCommand(bad), NEUTRAL, `input ${String(bad)}`);
  }
});

test("sanitizeCommand clamps every helm and rope field to [-1, 1]", () => {
  const hi = sanitizeCommand({ thrust: 50, steer: 40, lift: 99, reel: 12 });
  assert.deepEqual(hi, { ...NEUTRAL, thrust: 1, steer: 1, lift: 1, reel: 1 });
  const lo = sanitizeCommand({ thrust: -50, steer: -40, lift: -99, reel: -12 });
  assert.deepEqual(lo, { ...NEUTRAL, thrust: -1, steer: -1, lift: -1, reel: -1 });
});

test("sanitizeCommand coerces non-finite helm and rope fields to 0", () => {
  const out = sanitizeCommand({
    thrust: Number.NaN,
    steer: Number.POSITIVE_INFINITY,
    lift: Number.NEGATIVE_INFINITY,
    reel: Number.NaN,
    x: Number.NaN,
    z: Number.POSITIVE_INFINITY,
  });
  assert.deepEqual(out, NEUTRAL);
});

test("sanitizeCommand accepts only literal true for jump", () => {
  for (const truthy of [1, "yes", {}, [], "true"]) {
    assert.equal(sanitizeCommand({ jump: truthy }).jump, false, `jump ${String(truthy)}`);
  }
  assert.equal(sanitizeCommand({ jump: true }).jump, true);
  assert.equal(sanitizeCommand({ jump: false }).jump, false);
});

test("sanitizeCommand passes honest in-range values through unchanged", () => {
  const honest = {
    x: 0.5,
    z: -0.5,
    jump: true,
    sprint: true,
    thrust: 0.8,
    steer: -0.3,
    lift: 1,
    reel: -1,
  };
  assert.deepEqual(sanitizeCommand(honest), honest);
});

test("honest in-range input is unchanged by the clamp", () => {
  const a = createState();
  const b = createState();
  toggleHelm(a);
  toggleHelm(b);
  for (let i = 0; i < 60; i++) {
    step(a, { thrust: 1, steer: 0.5, lift: 1 });
    step(b, { thrust: 1, steer: 0.5, lift: 1 });
  }
  assert.deepEqual(a.ship.pos.toArray(), b.ship.pos.toArray());
});
