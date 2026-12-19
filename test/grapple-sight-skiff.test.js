import test from "node:test";
import { example } from "../src/hull.js";
import { rockHidesRings, sightWhileMoving } from "./.helpers/grapple-sight.js";

// Grapple targeting on the skiff against an independent sampled sight test,
// while the ship moves, turns and banks and the player stands on the deck or on
// an island. The starter is in grapple-sight-and-json.test.js, so node runs the
// two in parallel. Seeded PRNG only.

test("skiff: ring sight and reach hold while the ship moves, turns and banks", () => {
  sightWhileMoving(() => example(false));
});

test("skiff: from island tops, rings behind rock are never in sight", () => {
  rockHidesRings(() => example(false));
});
