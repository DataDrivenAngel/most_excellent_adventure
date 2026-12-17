import assert from "node:assert/strict";
import test from "node:test";
import { chooseTarget, inAim } from "../src/targeting.js";

// inAim and the surface copy check their inputs: a ring record with a
// distance or alignment no measurement can produce is not aimed at, and a
// surface part or type that is not a string is no target.

const ring = (over) => ({ id: 0, align: 1, inputDir: 0, distance: 5, visible: true, ...over });

test("a ring with an impossible distance or alignment is not aimed at", () => {
  assert.equal(inAim(ring({})), true);
  assert.equal(inAim(ring({ distance: 0 })), true);
  // A real dead-centre aim can measure a rounding step above 1.
  assert.equal(inAim(ring({ align: 1 + 1e-12 })), true);
  for (const distance of [-5, -0.001, Number.NaN, undefined, "5", null]) {
    assert.equal(inAim(ring({ distance })), false, `distance ${String(distance)}`);
  }
  for (const align of [2, 1.0001, Number.NaN, Number.POSITIVE_INFINITY, undefined, "1"]) {
    assert.equal(inAim(ring({ align })), false, `align ${String(align)}`);
  }
  assert.equal(chooseTarget({ candidates: [ring({ distance: -5 })] }), null);
  assert.equal(chooseTarget({ candidates: [ring({ align: 2 })] }), null);
});

test("a surface part or type that is not a string is no target", () => {
  const local = { x: 1, y: 2, z: 3 };
  const pick = (target) => chooseTarget({ surfaceHit: { target, distance: 3 } });
  for (const bad of [{}, 7, null, ["0,1"]]) {
    assert.equal(pick({ local, part: bad }), null, `part ${JSON.stringify(bad)}`);
    assert.equal(pick({ local, part: "0,1", type: bad }), null, `type ${JSON.stringify(bad)}`);
  }
  assert.deepEqual(pick({ local, part: "0,1", type: "deck" }), {
    local,
    part: "0,1",
    type: "deck",
  });
});
