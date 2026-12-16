import assert from "node:assert/strict";
import test from "node:test";
import { ITEMS } from "../src/cargo.js";
import { catalog, cell, piece } from "../src/hull.js";
import { starter, stats } from "../src/parts.js";

// Step 1 wiring: a cargo crate's contents add to the ship's total mass, so a
// loaded hull weighs more and climbs less. The crate's catalog mass is the
// empty tare; contents are summed on top (not double-counted).

test("an empty crate adds exactly its tare and contents add on top", () => {
  const base = stats(starter());
  assert.equal(base.mass, 1000);

  const withCrate = starter();
  withCrate[cell(0, 2)] = piece("crate", 0, 2);
  const tare = stats(withCrate);
  assert.equal(tare.mass, base.mass + catalog.crate.mass);

  const loaded = starter();
  const crate = piece("crate", 0, 2);
  crate.contents = [
    { item: "ore", qty: 2 },
    { item: "timber", qty: 3 },
  ];
  loaded[cell(0, 2)] = crate;
  const full = stats(loaded);

  const contentsMass = 2 * ITEMS.ore + 3 * ITEMS.timber;
  // Mass rises by exactly the contents mass, no tare double-count.
  assert.equal(full.mass, tare.mass + contentsMass);
  // A heavier hull climbs less.
  assert.ok(full.climb < tare.climb);
});

test("a hull with no crate is unchanged", () => {
  // Reading stats never mutates the parts, and the bare starter is untouched.
  stats(starter());
  assert.equal(stats(starter()).mass, 1000);
});

test("an unknown cargo item contributes no mass", () => {
  const parts = starter();
  const crate = piece("crate", 0, 2);
  crate.contents = [{ item: "mystery", qty: 9 }];
  parts[cell(0, 2)] = crate;
  assert.equal(stats(parts).mass, 1000 + catalog.crate.mass);
});
