import assert from "node:assert/strict";
import test from "node:test";
import { addRuins, inscriptionAt } from "../src/ruins.js";
import { groundAt } from "../src/terrain.js";
import { Group } from "../vendor/three.core.min.js";

test("both watch stations sit on land and reveal their own inscription nearby", () => {
  const land = new Group();
  addRuins(land);
  const messages = new Set();
  for (const { position: p } of land.children) {
    assert.notEqual(groundAt(p.x, p.z), null);
    assert.equal(p.y, groundAt(p.x, p.z));
    assert.ok(inscriptionAt(p));
    messages.add(inscriptionAt(p));
  }
  assert.equal(messages.size, 2);
  assert.equal(inscriptionAt({ x: 1, z: 12 }), undefined);
});
