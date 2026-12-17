import assert from "node:assert/strict";
import test from "node:test";
import { chest, createState, step } from "../src/sim.js";
import { groundAt } from "../src/terrain.js";
import { Vector3 } from "../vendor/three.core.min.js";

// Steering on a rope pumps a swing but cannot build speed without bound. The
// anchor is fixed in open air, well clear of the ship and the islands.
const ANCHOR = new Vector3(300, 200, 300);

function hang(length, angle = 0) {
  const s = createState();
  const p = s.player;
  p.grounded = false;
  p.onIsland = false;
  p.pos.set(
    ANCHOR.x + Math.sin(angle) * length,
    ANCHOR.y - Math.cos(angle) * length - chest,
    ANCHOR.z,
  );
  p.vel.set(0, 0, 0);
  p.rope = { index: { fixed: ANCHOR.clone() }, length, pull: 0 };
  return s;
}

const finite = (v) => [v.x, v.y, v.z].every(Number.isFinite);

test("the test anchor hangs in open air", () => {
  assert.equal(groundAt(ANCHOR.x, ANCHOR.z), null);
});

test("pumping from rest for 10 s on an 8 m rope stays under 15 m/s", () => {
  const s = hang(8);
  const p = s.player;
  let fastest = 0;
  for (let i = 0; i < 600; i++) {
    step(s, { x: p.vel.x >= 0 ? 1 : -1 });
    assert.ok(finite(p.pos) && finite(p.vel));
    fastest = Math.max(fastest, p.vel.length());
  }
  assert.ok(p.rope, "still on the rope");
  assert.ok(fastest < 15, `pumped to ${fastest.toFixed(1)} m/s`);
  assert.ok(fastest > 8, `pumping still builds a swing (${fastest.toFixed(1)} m/s)`);
});

test("a swing released at the bottom keeps its pendulum speed", () => {
  const length = 8;
  const angle = Math.PI / 3;
  const s = hang(length, angle);
  const p = s.player;
  let lowest = Infinity;
  for (let i = 0; i < 600 && p.pos.y <= lowest; i++) {
    lowest = p.pos.y;
    step(s, {});
  }
  const pendulum = Math.sqrt(2 * 16 * length * (1 - Math.cos(angle)));
  const atBottom = Math.hypot(p.vel.x, p.vel.z);
  assert.ok(atBottom > 0.9 * pendulum, `${atBottom.toFixed(2)} of ${pendulum.toFixed(2)} m/s`);
  p.rope = null;
  step(s, {});
  assert.ok(Math.hypot(p.vel.x, p.vel.z) > 0.99 * atBottom, "release keeps the momentum");
});

test("reeling in still shortens the rope at 5 m/s", () => {
  const s = hang(8);
  for (let i = 0; i < 60; i++) step(s, { reel: -1, x: 1 });
  assert.ok(Math.abs(s.player.rope.length - 3) < 0.01, `${s.player.rope.length}`);
  assert.ok(finite(s.player.pos) && finite(s.player.vel));
});
