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

test("a dock strike reads as dock contact, with the same endings", () => {
  for (const dock of [0, 1]) {
    const impact = { part: "p3_1_0", type: "tile", health: 40, speed: 6, dock, until: 2 };
    assert.equal(impactLabel(impact, { p3_1_0: {} }), "Dock contact · Deck 40%");
    assert.equal(impactLabel({ ...impact, health: 0 }, {}), "Dock contact · Deck lost");
  }
  // Any part reads the same as its island label, with only the prefix changed.
  for (const [part, type] of [
    ["starboard", "cruise"],
    ["hull", "hull"],
    ["p-2_0_0", "helm"],
  ]) {
    const island = { part, type, health: 10, speed: 10, dock: null, until: 2 };
    const label = impactLabel(island, { [part]: {} });
    assert.ok(label.startsWith("Island contact · "), label);
    assert.equal(
      impactLabel({ ...island, dock: 0 }, { [part]: {} }),
      label.replace("Island contact", "Dock contact"),
    );
  }
});

test("only an integer dock index reads as dock contact", () => {
  for (const dock of [null, undefined, 0.5, "0", Number.NaN, Number.POSITIVE_INFINITY]) {
    const impact = { part: "hull", type: "hull", health: 70, speed: 5, dock, until: 2 };
    assert.equal(impactLabel(impact, { hull: {} }), "Island contact · hull 70%", String(dock));
  }
});
