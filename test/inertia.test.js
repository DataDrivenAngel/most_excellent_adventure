import assert from "node:assert/strict";
import test from "node:test";
import { bare, cell, piece } from "../src/hull.js";
import { stats } from "../src/parts.js";

// Build a custom (keel) hull carrying two equal ballast blocks placed
// symmetrically at +/- offset on the x axis. Total mass is identical across
// offsets, so only the spread of mass about the center changes. This isolates
// the rotational-inertia effect the roadmap calls for without touching the sim.
function ballastedHull(offset, type = "beam") {
  const parts = bare();
  parts[cell(offset, 0)] = piece(type, offset, 0);
  parts[cell(-offset, 0)] = piece(type, -offset, 0);
  return parts;
}

test("spreading ballast farther from the center increases rotational inertia", () => {
  const compact = stats(ballastedHull(1));
  const spread = stats(ballastedHull(4));
  // Same parts and total mass: only the distribution differs.
  assert.equal(spread.mass, compact.mass);
  // Roadmap property (phase 2): a wider mass distribution raises yaw inertia.
  assert.ok(spread.inertia > compact.inertia);
});

test("higher yaw inertia never increases turn authority", () => {
  const compact = stats(ballastedHull(1));
  const spread = stats(ballastedHull(4));
  // More inertia resists yaw, so steering response must not improve.
  assert.ok(spread.turn <= compact.turn);
});

test("a heavy, wide hull turns strictly slower than a compact one", () => {
  // Enough spread and mass to clear the agility cap, so the inertia-to-handling
  // link actually bites rather than saturating at the cap.
  const compact = stats(ballastedHull(1, "keel"));
  const wide = stats(ballastedHull(6, "keel"));
  assert.ok(wide.inertia > compact.inertia);
  assert.ok(wide.turn < compact.turn);
});
