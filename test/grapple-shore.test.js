import assert from "node:assert/strict";
import test from "node:test";
import { makeGrappleView, ropeAnchor } from "../src/grapple-view.js";
import { makeMooringView } from "../src/mooring-view.js";
import { attach, createState, moor } from "../src/sim.js";
import { docks } from "../src/terrain.js";
import { Group, Vector3 } from "../vendor/three.module.min.js";

// The grapple cord and the mooring rope are separate objects: a player on a
// grapple rope while the ship is moored at a shore sees both, and hiding the
// grapple view (as the refit preview does) leaves the mooring rope and anchor.

const home = docks[0];

function grappledAtShore() {
  const s = createState();
  s.ship.pos.set(home.x + 5, home.y, home.z + 3);
  s.piloting = true;
  assert.equal(moor(s), true);
  assert.equal(s.ship.moored.kind, "shore");
  s.piloting = false;
  const p = s.player.pos;
  attach(s, { fixed: { x: p.x + 4, y: p.y + 6, z: p.z - 3 } });
  assert.ok(s.player.rope, "the player is on a grapple rope");
  return s;
}

test("a grapple at a shore berth draws the cord and the mooring rope", () => {
  const s = grappledAtShore();
  const scene = new Group();
  const mooring = makeMooringView(scene);
  const grapple = makeGrappleView(scene);
  assert.notEqual(grapple.cord, mooring.rope);
  const hand = new Vector3().copy(s.player.pos);
  hand.y += 1.4;
  mooring.update(s);
  grapple.update(s.player.rope, ropeAnchor(s.ship, s.player.rope), hand, s.time);
  assert.equal(mooring.rope.visible, true, "the mooring rope");
  assert.equal(mooring.anchor.visible, true, "the shore anchor");
  assert.equal(grapple.cord.visible, true, "the grapple cord");
  assert.equal(grapple.hook.visible, true, "the grapple hook");
  grapple.hide();
  assert.equal(grapple.cord.visible, false);
  assert.equal(mooring.rope.visible, true, "hiding the grapple keeps the mooring rope");
  assert.equal(mooring.anchor.visible, true, "hiding the grapple keeps the anchor");
});
