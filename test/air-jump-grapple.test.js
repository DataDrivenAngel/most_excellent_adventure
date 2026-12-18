import assert from "node:assert/strict";
import test from "node:test";
import { attach, createState, step } from "../src/sim.js";
import { Vector3 } from "../vendor/three.core.min.js";

// A grapple restores the air jump: jump, air jump, grapple, let go, and the
// next press air-jumps again, once. Releasing is what Space does on a rope in
// game.js (rope = null); the following Space is a jump command.

function frames(s, n, input = {}) {
  for (let i = 0; i < n; i++) step(s, input);
}

function anchorAbove(player) {
  return { fixed: player.pos.clone().add(new Vector3(0, 6, 0)) };
}

test("grappling restores the air jump, once per grapple", () => {
  const s = createState();
  const p = s.player;
  frames(s, 30);
  assert.ok(p.grounded, "starts on deck");

  step(s, { jump: true });
  assert.ok(!p.grounded, "jumped off the deck");
  frames(s, 10);
  step(s, { jump: true });
  assert.equal(p.airJump, false, "air jump spent");
  assert.ok(p.vel.y > 7, "air jump lifted");

  frames(s, 10);
  attach(s, anchorAbove(p));
  assert.ok(p.rope, "grappled in the air");
  assert.equal(p.airJump, true, "grapple restores the air jump");
  frames(s, 5);
  p.rope = null;

  frames(s, 2);
  step(s, { jump: true });
  assert.equal(p.airJump, false, "air jump after the grapple is spent");
  assert.ok(p.vel.y > 7, "air jump after the grapple lifted");

  frames(s, 5);
  const before = p.vel.y;
  step(s, { jump: true });
  assert.ok(p.vel.y < before, "no second air jump without another grapple");
});

test("switching to a new anchor in the air also restores the air jump", () => {
  const s = createState();
  const p = s.player;
  frames(s, 30);
  step(s, { jump: true });
  frames(s, 10);
  attach(s, anchorAbove(p));
  p.airJump = false;
  frames(s, 5);
  attach(s, { fixed: p.pos.clone().add(new Vector3(3, 6, 0)) });
  assert.ok(p.rope, "switched anchors");
  assert.equal(p.airJump, true);
});
