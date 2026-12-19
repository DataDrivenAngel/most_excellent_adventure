import assert from "node:assert/strict";
import test from "node:test";
import { chooseTarget } from "../src/targeting.js";

// The surface under the reticle reaches chooseTarget from a raycast, but the
// function is pure and must not trust its shape: a malformed hit is no target
// rather than an exception, and only a finite distance of zero or more counts.

const at = { x: 1, y: 2, z: 3 };
const pick = (surfaceHit) => chooseTarget({ candidates: [], surfaceHit });

test("a malformed surface target is no target, without throwing", () => {
  const bad = [
    {},
    { fixed: null },
    { fixed: 5 },
    { fixed: { x: 1, y: Number.NaN, z: 3 } },
    { local: null },
    { local: "here" },
    { local: { x: 1, y: 2 } },
    Object.create({ fixed: at }),
    Object.create({ local: at }),
  ];
  for (const target of bad) {
    assert.equal(pick({ target, distance: 3 }), null, JSON.stringify(target));
  }
});

test("only a finite surface distance of zero or more counts", () => {
  for (const distance of [-1, -0.001, Number.NaN, Number.POSITIVE_INFINITY, undefined, "3"]) {
    assert.equal(pick({ target: { fixed: at }, distance }), null, String(distance));
  }
  assert.deepEqual(pick({ target: { fixed: at }, distance: 0 }), { fixed: at });
});

test("well-formed surface targets still come back as plain copies", () => {
  assert.deepEqual(pick({ target: { fixed: at }, distance: 3 }), { fixed: at });
  assert.deepEqual(pick({ target: { local: at, part: "0,1", type: "deck" }, distance: 3 }), {
    local: at,
    part: "0,1",
    type: "deck",
  });
  assert.deepEqual(pick({ target: { local: at }, distance: 3 }), { local: at });
});
