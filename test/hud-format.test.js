import assert from "node:assert/strict";
import test from "node:test";
import { formatVerticalSpeed, headingToCompass } from "../src/hud-format.js";

test("cardinal yaws map to the right compass heading and label", () => {
  assert.deepEqual(headingToCompass(0), { deg: 0, label: "N" });
  assert.deepEqual(headingToCompass(Math.PI / 2), { deg: 90, label: "E" });
  assert.deepEqual(headingToCompass(Math.PI), { deg: 180, label: "S" });
  assert.deepEqual(headingToCompass((3 * Math.PI) / 2), { deg: 270, label: "W" });
});

test("intercardinal and wrapped yaws resolve correctly", () => {
  assert.equal(headingToCompass(Math.PI / 4).label, "NE");
  assert.deepEqual(headingToCompass(2 * Math.PI), { deg: 0, label: "N" }); // full turn wraps
  assert.deepEqual(headingToCompass(-Math.PI / 2), { deg: 270, label: "W" }); // negative wraps
  assert.equal(headingToCompass(Number.NaN).deg, 0); // bad input falls back to N
});

test("vertical speed is signed and fixed to one decimal", () => {
  assert.equal(formatVerticalSpeed(2.34), "+2.3 m/s");
  assert.equal(formatVerticalSpeed(-1.26), "-1.3 m/s");
  assert.equal(formatVerticalSpeed(0), "0.0 m/s");
});

test("near-zero or bad vertical speed reads as level with no sign", () => {
  assert.equal(formatVerticalSpeed(0.02), "0.0 m/s");
  assert.equal(formatVerticalSpeed(-0.0), "0.0 m/s");
  assert.equal(formatVerticalSpeed(Number.NaN), "0.0 m/s");
});
