import assert from "node:assert/strict";
import test from "node:test";
import { cell, example } from "../src/hull.js";
import { attach, createState, install, step } from "../src/sim.js";
import { Vector3 } from "../vendor/three.core.min.js";

// Round 9 Step 3: a rope anchored to a ship part releases safely when that part
// breaks and detaches, leaving the player free with a finite velocity rather
// than tethered to a vanished point. Deterministic.

test("the rope releases when its anchor part breaks, keeping a finite velocity", () => {
  const s = createState();
  install(s, example(false), true);
  const { ship, player } = s;
  const partId = cell(0, 1); // a bow-side tile to grapple

  player.grounded = false;
  attach(s, { local: new Vector3(0, 0, 0), part: partId });
  assert.ok(player.rope); // attached
  assert.equal(player.rope.index.part, partId);

  ship.parts[partId].health = 0; // the anchor part breaks
  step(s); // detachBroken sheds it and should release the rope

  assert.equal(player.rope, null); // released, not tethered to a gone part
  assert.equal(ship.parts[partId], undefined); // the part detached
  assert.ok([player.vel.x, player.vel.y, player.vel.z].every(Number.isFinite)); // sane velocity
});

test("a rope to an intact part is unaffected by an unrelated break", () => {
  const s = createState();
  install(s, example(false), true);
  const { ship, player } = s;
  player.grounded = false;
  attach(s, { local: new Vector3(0, 0, 0), part: cell(0, 1) });
  assert.ok(player.rope);
  // Break a different part; the rope to (0,1) must stay attached.
  ship.parts[cell(0, -1)].health = 0;
  step(s);
  assert.ok(player.rope); // still tethered to its own (intact) anchor
  assert.equal(player.rope.index.part, cell(0, 1));
});
