import assert from "node:assert/strict";
import test from "node:test";
import { impactLabel } from "../src/impact-label.js";

test("a strike on a fitted part shows its name and health at the strike", () => {
  const impact = { part: "p3_1_0", type: "tile", health: 40, speed: 6, until: 2 };
  assert.equal(impactLabel(impact, { p3_1_0: {} }), "Island contact · Deck 40%");
});

test("a strike that broke its part names it as lost", () => {
  const impact = { part: "p3_1_0", type: "tile", health: 0, speed: 9, until: 2 };
  assert.equal(impactLabel(impact, {}), "Island contact · Deck lost");
});

test("an unknown or inherited type id falls back to the part id", () => {
  for (const type of ["hull", "constructor", undefined]) {
    const impact = { part: "hull", type, health: 70, speed: 5, until: 2 };
    assert.equal(impactLabel(impact, { hull: {} }), "Island contact · hull 70%");
  }
});
