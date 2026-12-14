import assert from "node:assert/strict";
import test from "node:test";
import { assemble, blueprint } from "../src/blueprint.js";
import { cell, disconnected, example, piece, placementError, supported } from "../src/hull.js";
import { starter } from "../src/parts.js";

function put(parts, type, x, z, y = 2, rotation = 0) {
  const p = piece(type, x, z, y, rotation);
  assert.equal(placementError(parts, p), "");
  parts[cell(x, z, y)] = p;
}

test("starter and skiff accept a raised deck directly over a clear floor", () => {
  for (const parts of [starter(), example(false)]) {
    put(parts, "riser", 2, 1);
    put(parts, "tile", 3, 1);
    assert.ok(supported(parts, 3, 1, 2));
    assert.deepEqual(assemble(blueprint(parts)), parts);
    assert.ok(placementError(parts, piece("riser", 5, 4, 2)));
  }
});
test("a separate pillar supports a beam and extension, never a mid-height floor", () => {
  const parts = starter();
  put(parts, "pillar", 2, 1, 1);
  put(parts, "beam", 2, 1);
  put(parts, "tile", 3, 1);
  assert.deepEqual(assemble(blueprint(parts)), parts);
  assert.equal(supported(parts, 2, 1, 1), false);
  delete parts[cell(2, 1, 1)];
  assert.equal(disconnected(parts).length, 2);
  assert.throws(() => assemble(blueprint(parts)));
});
test("sail and boom clearance applies in either installation order and on load", () => {
  const parts = example(false);
  put(parts, "riser", -2, 1);
  put(parts, "tile", -1, 1);
  const p = piece("tile", -1, 0, 2);
  assert.match(placementError(parts, p), /boom/);
  parts[cell(-1, 0, 2)] = p;
  assert.throws(() => assemble(blueprint(parts)), /mast|boom/);
  delete parts[cell(1, 0)];
  assert.match(placementError(parts, piece("sail", 1, 0)), /mast/);
  assert.match(placementError(starter(), piece("riser", 0, 0, 2)), /mast/);
});
