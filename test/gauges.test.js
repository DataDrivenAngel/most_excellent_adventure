import assert from "node:assert/strict";
import test from "node:test";
import { gaugeFill } from "../src/gauges.js";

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
