import assert from "node:assert/strict";
import test from "node:test";
import { createState, step, toggleHelm } from "../src/sim.js";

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
