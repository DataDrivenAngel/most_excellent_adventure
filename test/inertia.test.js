import assert from "node:assert/strict";
import test from "node:test";
import { bare, cell, disconnected, piece } from "../src/hull.js";
import { stats } from "../src/parts.js";

// Two hulls that share one connected skeleton and differ only in where two
// equal metal ballast blocks sit. A keel spine carries lateral tile bridges out
// to z = +/-4 on both sides; the ballast attaches to that bridge at |z| = 1
// (compact) or |z| = 4 (spread). Because the skeleton and the ballast are
// identical, total mass is the same and only the spread of mass about the yaw
// axis changes. Unlike a free-floating block, every part stays connected, so
// the layout is a hull that could actually be built, which is what makes the
// inertia-to-handling assertions meaningful.
function ballastedHull(zBallast) {
  const parts = bare(); // keel at (0, 0)
  parts[cell(-1, 0)] = piece("keel", -1, 0);
  parts[cell(1, 0)] = piece("keel", 1, 0);
  // Lateral bridges reaching z = +/-4, identical in every hull.
  for (const side of [-1, 1]) {
    for (let z = 1; z <= 4; z++) parts[cell(1, side * z)] = piece("tile", 1, side * z);
  }
  // Two equal metal ballast blocks, the only thing that moves between hulls.
  for (const side of [-1, 1]) {
    parts[cell(0, side * zBallast)] = { ...piece("tile", 0, side * zBallast), material: "metal" };
  }
  return parts;
}

test("the ballasted test hulls are fully connected at both ballast offsets", () => {
  // Guards the premise: neither layout is a free-floating structure, so the
  // inertia difference below comes from a real, buildable hull.
  assert.deepEqual(disconnected(ballastedHull(1)), []);
  assert.deepEqual(disconnected(ballastedHull(4)), []);
});

test("spreading equal ballast farther from the center increases rotational inertia", () => {
  const compact = stats(ballastedHull(1));
  const spread = stats(ballastedHull(4));
  // Same skeleton and same two metal blocks: only the distribution differs.
  assert.equal(spread.mass, compact.mass);
  // Roadmap property (phase 2): a wider mass distribution raises yaw inertia.
  assert.ok(spread.inertia > compact.inertia);
});

test("higher yaw inertia never increases turn authority", () => {
  const compact = stats(ballastedHull(1));
  const spread = stats(ballastedHull(4));
  // More inertia resists yaw, so steering response must not improve, and with
  // this much spread it strictly drops rather than saturating at the cap.
  assert.ok(spread.turn < compact.turn);
});
