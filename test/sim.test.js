import assert from "node:assert/strict";
import test from "node:test";
import {
  anchor,
  attach,
  chest,
  constrain,
  createState,
  deckLocal,
  step,
  toggleHelm,
} from "../src/sim.js";
import { ceilingAt, groundAt, islands } from "../src/terrain.js";
import { Vector3 } from "../vendor/three.core.min.js";

test("deck carries a standing passenger through hover and landing", () => {
  const state = createState();
  step(state, { jump: true });
  assert.ok(state.player.pos.y > 0);
  for (let i = 0; i < 600; i++) {
    step(state);
    if (i > 90) assert.ok(Math.abs(state.player.pos.y - state.ship.pos.y) < 1e-8);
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
  assert.ok(p.pos.y > 2);
  p.pos.z = 3;
  for (let i = 0; i < 360; i++) step(state, { reel: 1 });
  assert.equal(p.rope.length, 24);
  assert.ok(p.pos.y < -12);
});

test("pilot a turn, leave helm and jump with the coasting deck", () => {
  const state = createState();
  const { player: p, ship } = state;
  toggleHelm(state);
  attach(state);
  assert.equal(p.rope, null);
  for (let i = 0; i < 90; i++) step(state, { thrust: 1, steer: 1, lift: 1 });
  assert.ok(ship.pos.x > 2 && ship.pos.z > 1 && ship.pos.y > 2);
  toggleHelm(state);
  for (let i = 0; i < 30; i++) {
    step(state);
    assert.ok(p.grounded);
    const local = deckLocal(ship, p.pos);
    assert.ok(local.distanceTo(new Vector3(-3.5, 0, 0.96)) < 1e-6);
  }
  step(state, { jump: true });
  assert.ok(p.vel.length() > 7);
  toggleHelm(state);
  assert.ok(!state.piloting);
  for (let i = 0; i < 300; i++) step(state);
  assert.ok(Math.hypot(ship.vel.x, ship.vel.z) < 0.2);
});

test("switching spars in the air keeps momentum and follows the new anchor", () => {
  const state = createState();
  attach(state);
  for (let i = 0; i < 50; i++) step(state);
  const p = state.player;
  const before = p.vel.clone();
  attach(state, 1);
  assert.deepEqual(p.vel, before);
  assert.equal(p.rope.index, 1);
  for (let i = 0; i < 100; i++) step(state, { reel: -1 });
  const point = anchor(state.ship, 1);
  point.y -= chest;
  assert.ok(p.pos.distanceTo(point) <= 1.201);
  assert.ok(p.pos.z < 0);
});

test("one midair jump reaches the first island and recharges on landing", () => {
  const state = createState();
  const p = state.player;
  p.pos.set(1, 0, 1.4);
  for (let i = 0; i < 95; i++) {
    step(state, { z: 1, jump: i === 0 || i === 26 || i === 50 });
    if (i === 26) assert.ok(p.vel.y > 7);
    if (i === 50) assert.ok(p.vel.y < 1);
  }
  assert.ok(p.onIsland);
  step(state, { jump: true });
  assert.ok(!p.grounded);
  for (let i = 0; i < 25; i++) step(state);
  step(state, { jump: true });
  assert.ok(p.vel.y > 7);
});

test("islands support walking independently of the ship until the edge", () => {
  for (const { x, y, z, r } of islands) {
    const state = createState();
    const p = state.player;
    p.pos.set(x, y + 1, z);
    p.grounded = false;
    state.ship.vel.x = 5;
    state.ship.turn = 1;
    for (let i = 0; i < 90; i++) step(state);
    assert.ok(p.onIsland);
    assert.ok(p.pos.distanceTo(new Vector3(x, y, z)) < 1e-6);
    toggleHelm(state);
    assert.equal(state.piloting, false);
    for (let i = 0; i < 450 && p.onIsland; i++) {
      step(state, { x: 1 });
      const floor = groundAt(p.pos.x, p.pos.z);
      if (floor !== null) assert.equal(p.pos.y, floor);
    }
    for (let i = 0; i < 70; i++) step(state);
    assert.ok(p.pos.x > x + r * 0.7 && p.pos.y < y && !p.grounded);
  }
});

test("surface anchors stay fixed on land and rotate with the hull", () => {
  const state = createState();
  const fixed = new Vector3(1, 0, 12);
  attach(state, { fixed });
  state.ship.pos.x = 5;
  state.ship.yaw = Math.PI / 2;
  assert.deepEqual(anchor(state.ship, state.player.rope.index), fixed);
  attach(state, { local: new Vector3(2, 1, 0) });
  assert.ok(anchor(state.ship, state.player.rope.index).distanceTo(new Vector3(5, 1, -2)) < 1e-6);
});

test("every hillside face has matching walkable elevation", () => {
  for (const land of islands) {
    for (const [a, b, c] of land.wedges.flat()) {
      const mid = a.clone().add(b).add(c).divideScalar(3);
      const height = groundAt(mid.x, mid.z);
      assert.ok(height !== null && Math.abs(height - mid.y) < 1e-6);
    }
  }
});

test("walking accelerates and braking takes several steps", () => {
  const s = createState();
  step(s, { x: 1 });
  assert.ok(s.player.vel.x > 0 && s.player.vel.x < 1);
  for (let i = 0; i < 15; i++) step(s, { x: 1 });
  step(s);
  assert.ok(s.player.vel.x > 3);
  for (let i = 0; i < 10; i++) step(s);
  assert.ok(Math.abs(s.player.vel.x) < 1e-6);
});

test("fast releases retain speed and diving reaches terminal velocity", () => {
  const s = createState();
  const p = s.player;
  p.grounded = false;
  p.pos.set(0, 10, -12);
  p.vel.set(16, 0, 0);
  for (let i = 0; i < 95; i++) step(s);
  assert.equal(p.vel.y, -24);
  assert.ok(p.vel.x > 14);
});

test("pumping a taut rope builds sideways speed without stretching", () => {
  const s = createState();
  const p = s.player;
  p.grounded = false;
  p.pos.set(0, 0, -10);
  const fixed = new Vector3(0, 10, -10);
  attach(s, { fixed });
  for (let i = 0; i < 30; i++) step(s, { x: 1 });
  // Half a second at TETHER_STEER from rest: a gentle push, not a launch.
  assert.ok(p.vel.x > 2);
  assert.ok(
    p.pos
      .clone()
      .add(new Vector3(0, chest, 0))
      .distanceTo(fixed) <=
      p.rope.length + 1e-6,
  );
  p.rope = null;
  const speed = p.vel.x;
  step(s);
  assert.ok(p.vel.x > speed * 0.99);
});

test("the ship spools up, heels into a turn and rights itself after release", () => {
  const state = createState();
  const { ship } = state;
  toggleHelm(state);
  step(state, { thrust: 1 });
  assert.ok(ship.vel.x > 0 && ship.vel.x < 0.02);
  for (let i = 0; i < 95; i++) step(state, { thrust: 1, steer: 1, lift: 1 });
  assert.ok(ship.bank > 0.08 && ship.bank < 0.3);
  assert.ok(deckLocal(ship, anchor(ship)).distanceTo(new Vector3(1.65, 4.55, 2.85)) < 1e-6);
  const y = ship.pos.y;
  for (let i = 0; i < 60; i++) step(state);
  assert.ok(ship.pos.y > y);
  for (let i = 0; i < 180; i++) step(state);
  assert.ok(Math.abs(ship.bank) < 0.001 && Math.abs(ship.pos.y - ship.altitude) < 0.7);
});

test("an island underside blocks a climb from below", () => {
  const s = createState();
  const p = s.player;
  const land = islands[0]; // practice island (1,0,12) r=3, flat top at y=0
  p.pos.set(land.x + 1, -8, land.z);
  p.grounded = false;
  p.onIsland = false;
  p.vel.set(0, 20, 0); // launch straight up, hard enough to punch through unfixed
  // 80 steps: long enough to reach the top unfixed, short of the abyss-respawn at ~108.
  let maxY = p.pos.y;
  for (let i = 0; i < 80; i++) {
    step(s);
    maxY = Math.max(maxY, p.pos.y);
  }
  assert.ok(maxY < land.y); // never punched through to the top
  assert.equal(p.onIsland, false);
  const ceiling = ceilingAt(land.x + 1, land.z);
  assert.ok(ceiling !== null && p.pos.y < ceiling); // stayed under the underside
});
