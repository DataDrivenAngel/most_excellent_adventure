import assert from "node:assert/strict";
import test from "node:test";
import { example, piece } from "../src/hull.js";
import { stats } from "../src/parts.js";
import { createState, DT, install, liftPods, moor, step, toggleHelm, unmoor } from "../src/sim.js";

// A lift pod knocked off by an island strike leaves the hull like any broken
// part. The altitude hold must keep following lift's rules afterwards: the
// target stays where the pilot set it while nobody flies by hand, a manual
// command takes over and drags the target along, and releasing re-captures it.
function podStrike() {
  const s = createState();
  const b = s.ship;
  install(s, example(false), true);
  toggleHelm(s);
  b.pos.set(1, -1, 0);
  b.altitude = -1;
  b.yaw = -Math.PI / 2; // bow toward the practice island, as in impact-detach.test.js
  // Cast off from the home dock's berth as the game does, so driving out past
  // the dock is no dock strike.
  assert.ok(moor(s));
  unmoor(s);
  for (const p of Object.values(b.parts)) if (p.type === "tile") p.health = 1;
  // A fragile pod on the bow corner that hits first, and a sound one at the stern
  // that holds the load on its own.
  const pod = (id, health) => {
    const { x, z } = b.parts[id];
    b.parts[id] = { ...piece("lift", x, z), health };
  };
  pod("p3_1_0", 1);
  pod("p-3_-1_0", 100);
  b.altitudeTarget = -1;
  let tick = 0;
  while (!b.impact) {
    step(s, { thrust: 1 });
    assert.ok(++tick < 300, "the bow reaches the cliff");
    assert.equal(b.altitudeManual, false);
    assert.equal(b.altitudeTarget, -1);
  }
  return s;
}

test("a lift pod lost to an island strike leaves the hold consistent", () => {
  const s = podStrike();
  const b = s.ship;
  assert.equal(b.impact.type, "lift");
  assert.equal(b.impact.health, 0);
  assert.equal(Object.hasOwn(b.parts, b.impact.part), false);
  assert.equal(b.debris.at(-1).type, "lift");
  assert.equal(liftPods(b.parts).length, 1);

  for (let i = 0; i < 60; i++) {
    step(s, { thrust: -1 });
    assert.equal(b.altitudeTarget, -1);
    assert.equal(b.altitudeManual, false);
    assert.ok(Math.abs(b.altitude + 1) < 1e-9, `hold drifted to ${b.altitude}`);
  }

  const rate = stats(b.parts).climb * DT;
  step(s, { lift: 1 });
  assert.equal(b.altitudeManual, true);
  assert.equal(b.altitudeTarget, b.altitude);
  assert.ok(Math.abs(b.altitude - (-1 + rate)) < 1e-9, "the remaining pod still climbs");

  step(s, { lift: 0 });
  assert.equal(b.altitudeManual, false);
  assert.equal(b.altitudeTarget, b.altitude);
  assert.deepEqual(JSON.parse(JSON.stringify(b.impact)), b.impact);
});
