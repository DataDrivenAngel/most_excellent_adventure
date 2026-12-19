import assert from "node:assert/strict";
import test from "node:test";
import { crateMass, crateWithinCapacity, ITEMS, totalCargoMass } from "../src/cargo.js";

test("crateMass sums its contents plus the tare", () => {
  const contents = [
    { item: "ore", qty: 2 },
    { item: "timber", qty: 3 },
  ];
  const expected = 2 * ITEMS.ore + 3 * ITEMS.timber + ITEMS.crate_empty_tare;
  assert.equal(crateMass(contents), expected);
});

test("crateMass uses the given tare", () => {
  assert.equal(crateMass([{ item: "water", qty: 1 }], 20), 20 + ITEMS.water);
});

test("an unknown item contributes 0", () => {
  const contents = [
    { item: "ore", qty: 1 },
    { item: "mystery", qty: 5 },
  ];
  assert.equal(crateMass(contents, 0), ITEMS.ore);
});

test("negative, NaN or missing qty contributes 0", () => {
  assert.equal(crateMass([{ item: "ore", qty: -3 }], 0), 0);
  assert.equal(crateMass([{ item: "ore", qty: Number.NaN }], 0), 0);
  assert.equal(crateMass([{ item: "ore" }], 0), 0);
});

test("a prototype-key item contributes 0, not an inherited member", () => {
  // A client-supplied crate could name an Object.prototype key as its item.
  // Bracket lookup would resolve these to inherited members (truthy, not a
  // unit mass) and poison the total; the hasOwn guard must skip them.
  for (const item of ["constructor", "__proto__", "hasOwnProperty", "toString"]) {
    const mass = crateMass([{ item, qty: 5 }], 0);
    assert.equal(mass, 0, `item "${item}" should contribute 0`);
    assert.ok(Number.isFinite(mass));
  }
});

test("an empty crate is just its tare", () => {
  assert.equal(crateMass([], 0), 0);
  assert.equal(crateMass([]), ITEMS.crate_empty_tare);
});

test("totalCargoMass sums several crates", () => {
  const crates = [
    { contents: [{ item: "ore", qty: 1 }], tare: 0 },
    { contents: [{ item: "timber", qty: 2 }], tare: 0 },
  ];
  assert.equal(totalCargoMass(crates), ITEMS.ore + 2 * ITEMS.timber);
  assert.equal(totalCargoMass([]), 0);
});

test("crateWithinCapacity is true at or below the limit, false above it", () => {
  const contents = [{ item: "ore", qty: 1 }]; // 40 + tare
  const mass = ITEMS.ore + ITEMS.crate_empty_tare;
  assert.equal(crateWithinCapacity(contents, mass + 1), true);
  assert.equal(crateWithinCapacity(contents, mass), true); // exactly at the limit fits
  assert.equal(crateWithinCapacity(contents, mass - 1), false);
});
