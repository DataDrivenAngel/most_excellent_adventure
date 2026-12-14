import assert from "node:assert/strict";
import test from "node:test";
import { anchor, attach, chest, constrain, createState, step } from "../src/sim.js";
import { Vector3 } from "../vendor/three.core.min.js";

test("deck carries a standing passenger through hover and landing", () => {
  const state = createState();
  step(state, { jump: true });
  assert.ok(state.player.pos.y > 0);
  for (let i = 0; i < 600; i++) {
    step(state);
    if (i > 90) assert.equal(state.player.pos.y, state.ship.pos.y);
  }
});
test("slack is free, tension preserves tangential and anchor velocity", () => {
  const p = createState().player;
  p.rope = { length: 4 };
  p.pos.set(2, -chest, 0);
  p.vel.set(5, 1, 2);
  constrain(p, new Vector3(), new Vector3(1, 0, 0));
  assert.equal(p.vel.x, 5);
  p.pos.x = 5;
  constrain(p, new Vector3(), new Vector3(1, 0, 0));
  assert.equal(p.pos.x, 4);
  assert.deepEqual(p.vel.toArray(), [1, 1, 2]);
});
test("catch a fall from the rail, swing, release, then recover", () => {
  const state = createState();
  const p = state.player;
  for (let i = 0; i < 30; i++) step(state, { z: 1 });
  assert.ok(!p.grounded);
  attach(state);
  for (let i = 0; i < 100; i++) {
    step(state, { x: 1 });
    const point = anchor(state.ship);
    point.y -= chest;
    assert.ok(p.pos.distanceTo(point) <= p.rope.length + 1e-6);
  }
  const speed = p.vel.x;
  p.rope = null;
  step(state);
  assert.ok(Math.abs(p.vel.x - speed) < 0.2);
  for (let i = 0; i < 240; i++) step(state);
  assert.ok(p.grounded);
});

test("winch lifts smoothly, limits travel and keeps hold below deck", () => {
  const state = createState();
  const p = state.player;
  attach(state);
  step(state);
  assert.ok(p.pos.y > 0 && p.pos.y < 0.15);
  for (let i = 0; i < 90; i++) step(state, { reel: -1 });
  assert.equal(p.rope.length, 1.2);
  assert.ok(p.pos.y > 3);
  p.pos.z = 3;
  for (let i = 0; i < 360; i++) step(state, { reel: 1 });
  assert.equal(p.rope.length, 24);
  assert.ok(p.pos.y < -12);
});
