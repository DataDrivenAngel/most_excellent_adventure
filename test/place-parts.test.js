import assert from "node:assert/strict";
import test from "node:test";
import { cell, disconnected, example, piece, placementError, supported } from "../src/hull.js";

// The Round-4 catalog parts (lift pods, cargo crate) are edge parts, so the
// existing placement rules already let them connect to an adjacent deck and be
// removed again - no new hull.js rule is needed. Lock that in.
test("lift pods and a cargo crate drop beside a deck tile and lift off again", () => {
  for (const type of ["lift", "liftLight", "crate"]) {
    const parts = example(false); // custom hull with a deck tile at (3, 1)
    const p = piece(type, 3, 2); // empty socket beside that tile
    assert.equal(placementError(parts, p), "", `${type} should be placeable`);
    parts[cell(3, 2)] = p;
    assert.deepEqual(disconnected(parts), [], `${type} should be connected`);
    assert.ok(!supported(parts, 3, 2), `${type} is cargo/edge, not a walkable floor`);
    delete parts[cell(3, 2)]; // removable like any other part
    assert.deepEqual(disconnected(parts), []);
  }
});
