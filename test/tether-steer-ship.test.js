import assert from "node:assert/strict";
import test from "node:test";
import { anchor, attach, chest, createState, step, unmoor } from "../src/sim.js";

// Steering on a ship ring is measured against the ring, which moves with the
// ship. A player hanging from a cruising or turning ship steers forward and aft
// as well as on a ship at rest. The ship is held at a steady speed and turn
// each tick, so the only difference between two runs is the steering.

function hold(s, speed, turn) {
  s.ship.vel.set(speed, 0, 0);
  s.ship.turn = turn;
}

// Hanging 2.5 m below ring 0, at rest relative to the ship (the starter ship
// does not roll here, so its turn is the whole spin).
function hanging(speed, turn) {
  const s = createState();
  for (let i = 0; i < 30; i++) step(s);
  if (s.ship.moored) unmoor(s);
  hold(s, speed, turn);
  const p = s.player;
  const ring = anchor(s.ship, 0);
  p.grounded = false;
  p.onIsland = false;
  p.pos.set(ring.x, ring.y - 2.5 - chest, ring.z);
  p.vel.set(0, turn, 0).cross(p.pos.clone().sub(s.ship.pos)).add(s.ship.vel);
  attach(s, 0);
  assert.ok(p.rope, "hanging from ring 0");
  return s;
}

// Speed gained along world x by 20 ticks of steering, against 20 without.
function gain(speed, turn, dir) {
  const steered = hanging(speed, turn);
  const free = hanging(speed, turn);
  for (let i = 0; i < 20; i++) {
    hold(steered, speed, turn);
    hold(free, speed, turn);
    step(steered, { x: dir });
    step(free);
  }
  assert.ok(steered.player.rope && free.player.rope, "still on the rope");
  return (steered.player.vel.x - free.player.vel.x) * dir;
}

for (const dir of [1, -1]) {
  const name = dir > 0 ? "forward" : "aft";
  test(`${name} steering on a ship ring keeps its strength while the ship moves`, () => {
    const atRest = gain(0, 0, dir);
    assert.ok(atRest > 0.5, `steering works at rest (${atRest.toFixed(3)} m/s)`);
    for (const [speed, turn] of [
      [5, 0],
      [11, 0],
      [11, 0.3],
      [-11, 0],
    ]) {
      const moving = gain(speed, turn, dir);
      const ratio = moving / atRest;
      assert.ok(
        ratio > 0.8 && ratio < 1.2,
        `${speed} m/s, turn ${turn}: ${moving.toFixed(3)} against ${atRest.toFixed(3)} m/s at rest`,
      );
    }
  });
}

test("pumping on a ring of a cruising ship stays bounded relative to the ship", () => {
  const s = createState();
  for (let i = 0; i < 30; i++) step(s);
  if (s.ship.moored) unmoor(s);
  hold(s, 11, 0);
  const p = s.player;
  const ring = anchor(s.ship, 0);
  p.grounded = false;
  p.onIsland = false;
  p.pos.set(ring.x, ring.y - 8 - chest, ring.z);
  p.vel.copy(s.ship.vel);
  attach(s, 0);
  p.rope.length = 8;
  p.rope.pull = 0;
  let fastest = 0;
  for (let i = 0; i < 600; i++) {
    hold(s, 11, 0);
    step(s, { x: p.vel.x >= 11 ? 1 : -1 });
    fastest = Math.max(fastest, p.vel.clone().sub(s.ship.vel).length());
  }
  assert.ok(p.rope, "still on the rope");
  assert.ok(fastest < 15, `pumped to ${fastest.toFixed(1)} m/s relative to the ship`);
  assert.ok(fastest > 8, `pumping still builds a swing (${fastest.toFixed(1)} m/s)`);
});
