import assert from "node:assert/strict";
import test from "node:test";
import { cell, lookout } from "../src/hull.js";
import { climbLadder, createState, grabLedge, install, step } from "../src/sim.js";

// A ladder that breaks while the player climbs it ends the climb on that tick,
// as a rope anchored to a broken part is released. The player keeps a finite
// velocity and falls or lands under normal physics.
const LADDER = cell(2, 1, 2);
const finite = (v) => [v.x, v.y, v.z].every(Number.isFinite);

function climbing() {
  const s = createState();
  install(s, lookout(), true);
  s.player.pos.set(2, 0, 1); // at the foot of the lookout ladder
  climbLadder(s);
  assert.ok(s.player.climb, "the ladder is in reach");
  for (let i = 0; i < 20; i++) step(s);
  assert.ok(s.player.climb, "still climbing");
  return s;
}

function breakLadder() {
  const s = climbing();
  s.ship.parts[LADDER].health = 0;
  step(s);
  return s;
}

test("a ladder that breaks mid-climb ends the climb that tick", () => {
  const s = breakLadder();
  assert.equal(s.ship.parts[LADDER], undefined);
  assert.equal(s.player.climb, null);
  assert.equal(JSON.stringify(s.player.climb), "null");
  assert.ok(finite(s.player.pos) && finite(s.player.vel));
});

test("after the ladder breaks the player moves under normal physics", () => {
  const s = breakLadder();
  for (let i = 0; i < 300; i++) {
    step(s, { x: 0.3, z: -0.2 });
    assert.equal(s.player.climb, null);
    assert.ok(finite(s.player.pos) && finite(s.player.vel), `not finite at tick ${i}`);
  }
  assert.equal(s.player.grounded, true, "landed again");
});

test("a ledge climb survives an unrelated part breaking", () => {
  const s = createState();
  const p = s.player;
  p.grounded = false;
  p.pos.set(0, -0.6, 2.0); // just off the starter deck, as in ledge.test.js
  s.ship.parts[cell(4, 3)] = { type: "tile", x: 4, z: 3, y: 0, rotation: 0, health: 0 };
  grabLedge(s);
  assert.ok(p.climb?.ledge);
  step(s);
  assert.equal(s.ship.parts[cell(4, 3)], undefined, "the unrelated tile detached");
  assert.ok(p.climb?.ledge, "the ledge climb goes on");
});

test("breaking a ladder mid-climb is deterministic", () => {
  const run = () => {
    const s = breakLadder();
    const frames = [];
    for (let i = 0; i < 120; i++) {
      step(s, { x: 0.3 });
      frames.push(JSON.stringify(s));
    }
    return frames;
  };
  assert.deepEqual(run(), run());
});

test("a new state carries an explicit null climb", () => {
  const s = createState();
  assert.ok(Object.hasOwn(s.player, "climb"));
  assert.equal(s.player.climb, null);
});
