import assert from "node:assert/strict";
import test from "node:test";
import { cleanMaterial, cleanQty } from "../src/ui-input.js";

test("cleanMaterial keeps a known material", () => {
  assert.equal(cleanMaterial("wood"), "wood");
  assert.equal(cleanMaterial("metal"), "metal");
});

test("cleanMaterial falls back to wood for unknown, empty or non-string input", () => {
  assert.equal(cleanMaterial("stone"), "wood");
  assert.equal(cleanMaterial(""), "wood");
  assert.equal(cleanMaterial(undefined), "wood");
  assert.equal(cleanMaterial(null), "wood");
  assert.equal(cleanMaterial("toString"), "wood"); // not an own property of materials
});

test("cleanQty returns a valid non-negative number unchanged", () => {
  assert.equal(cleanQty(3), 3);
  assert.equal(cleanQty(0), 0);
  assert.equal(cleanQty(2.5), 2.5);
  assert.equal(cleanQty("4"), 4); // numeric string from a DOM field
});

test("cleanQty coerces negative, NaN, missing or non-finite input to 0", () => {
  assert.equal(cleanQty(-3), 0);
  assert.equal(cleanQty(Number.NaN), 0);
  assert.equal(cleanQty(undefined), 0);
  assert.equal(cleanQty("abc"), 0);
  assert.equal(cleanQty(Number.POSITIVE_INFINITY), 0);
});
