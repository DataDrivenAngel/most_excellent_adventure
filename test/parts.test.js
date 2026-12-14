import assert from "node:assert/strict";
import test from "node:test";
import { collide } from "../src/contact.js";
import { damage, starter, stats } from "../src/parts.js";
import { createState, step, toggleHelm } from "../src/sim.js";

function trial(port, starboard) {
  const state = createState();
  const { ship } = state;
  ship.parts.port.type = port;
  ship.parts.starboard.type = starboard;
  toggleHelm(state);
  for (let i = 0; i < 90; i++) step(state, { thrust: 1, lift: 1 });
  return ship;
}

test("both engine sockets affect acceleration, lift and steering", () => {
  const base = trial("cruise", "cruise"),
    fast = trial("racing", "racing"),
    light = trial("light", "light");
  assert.ok(fast.pos.x > base.pos.x && base.pos.x > light.pos.x);
  assert.ok(fast.pos.y < base.pos.y && base.pos.y < light.pos.y);
  assert.equal(base.yaw, 0);
  assert.ok(trial("empty", "cruise").yaw > 0);
  assert.ok(trial("cruise", "empty").yaw < 0);
  assert.equal(trial("empty", "empty").pos.x, 0);
});

test("an engine strike damages the correct pod and removal clears its collider", () => {
  const s = createState();
  const b = s.ship;
  b.pos.set(-2, -1, 0);
  b.altitude = -1;
  b.yaw = Math.PI / 2;
  toggleHelm(s);
  for (let i = 0; i < 180 && !b.impact; i++) step(s, { thrust: -1 });
  assert.equal(b.impact.part, "starboard");
  assert.equal(b.parts.port.health, 100);
  assert.ok(b.parts.starboard.health < 100);
  assert.ok(stats(b.parts).acceleration < 8);
  b.pos.z += 0.05;
  assert.equal(collide(b, "starboard").part, "starboard");
  b.pos.z += 0.05;
  b.parts.starboard.type = "empty";
  assert.equal(collide(b, "starboard"), null);
});

test("gentle docking is safe and disabled engines provide no thrust", () => {
  const parts = starter();
  damage(parts, { part: "hull", speed: 3 });
  assert.deepEqual(parts, starter());
  damage(parts, { part: "starboard", speed: 12 });
  assert.equal(parts.starboard.health, 0);
  assert.equal(stats(parts).acceleration, 4);
  damage(parts, { part: "mast", speed: 6 });
  damage(parts, { part: "hull", speed: 6 });
  assert.ok(stats(parts).drag > stats(starter()).drag);
  assert.ok(stats(parts).turn < stats(starter()).turn);
  assert.deepEqual(createState().ship.parts, starter());
});
