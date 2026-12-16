import assert from "node:assert/strict";
import test from "node:test";
import { ALT_MAX, ALT_MIN, clampAltitude, formatAltitudeTarget, gaugeFill } from "../src/gauges.js";

test("gaugeFill returns a clamped [0, 1] fraction", () => {
  assert.equal(gaugeFill(5, 10), 0.5);
  assert.equal(gaugeFill(0, 10), 0);
  assert.equal(gaugeFill(10, 10), 1);
  assert.equal(gaugeFill(15, 10), 1); // value over max clamps to full
});

test("gaugeFill treats absent, zero or bad inputs as empty", () => {
  assert.equal(gaugeFill(5, 0), 0); // no store present
  assert.equal(gaugeFill(5, undefined), 0);
  assert.equal(gaugeFill(undefined, 10), 0);
  assert.equal(gaugeFill(-3, 10), 0); // negative charge
  assert.equal(gaugeFill(Number.NaN, 10), 0);
  assert.equal(gaugeFill(5, Number.NaN), 0);
});

test("clampAltitude holds the target within the flight band", () => {
  assert.equal(clampAltitude(50), 50);
  assert.equal(clampAltitude(-5), ALT_MIN);
  assert.equal(clampAltitude(10000), ALT_MAX);
  assert.equal(clampAltitude(Number.NaN), ALT_MIN);
});

test("formatAltitudeTarget is a whole-metre, clamped label", () => {
  assert.equal(formatAltitudeTarget(48.6), "49 m");
  assert.equal(formatAltitudeTarget(-10), `${ALT_MIN} m`);
  assert.equal(formatAltitudeTarget(10000), `${ALT_MAX} m`);
});
