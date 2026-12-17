import assert from "node:assert/strict";
import test from "node:test";
import { WIND } from "../src/aero.js";
import { cell, example } from "../src/hull.js";
import { createState, install, moor, step, toggleHelm, unmoor } from "../src/sim.js";

// The ship spawns moored. At the helm, thrust or lift beyond a small deadband
// casts off inside step, through the same unmoor path as the G key, so a replay
// or a server reaches the same result. Steering alone never casts off, and
// nobody away from the helm can cast off.

const FIVE_MINUTES = 60 * 60 * 5; // ticks at DT = 1/60 s

// The game's spawn: berthed at the home dock in the ambient breeze.
function berthed(piloting = true) {
  const s = createState();
  s.ship.wind.set(WIND.x, 0, WIND.z);
  assert.equal(moor(s), true);
  if (piloting) toggleHelm(s);
  return s;
}

const json = (s) => JSON.stringify(s);

test("thrust at the helm casts off on the first tick and the ship gets under way", () => {
  for (const thrust of [1, -1, 0.3]) {
    const s = berthed();
    const berth = s.ship.pos.clone();
    step(s, { thrust });
    assert.equal(s.ship.moored, null, `thrust ${thrust} stayed moored`);
    assert.equal(s.ship.trialRunning, true);
    for (let i = 0; i < 180; i++) step(s, { thrust });
    assert.ok(s.ship.pos.distanceTo(berth) > 1, `thrust ${thrust} did not move the ship`);
  }
});

test("lift at the helm casts off and the ship climbs or sinks", () => {
  for (const lift of [1, -1]) {
    const s = berthed();
    const y = s.ship.altitude;
    step(s, { lift });
    assert.equal(s.ship.moored, null, `lift ${lift} stayed moored`);
    for (let i = 0; i < 60; i++) step(s, { lift });
    assert.ok(lift > 0 ? s.ship.altitude > y + 1 : s.ship.altitude < y - 1);
  }
});

test("casting off by throttle matches pressing G and then throttling", () => {
  const byThrottle = berthed();
  const byKey = berthed();
  unmoor(byKey);
  for (let i = 0; i < 90; i++) {
    step(byThrottle, { thrust: 1, steer: 0.4 });
    step(byKey, { thrust: 1, steer: 0.4 });
  }
  assert.equal(json(byThrottle), json(byKey));
});

test("steering alone or a command inside the deadband stays moored", () => {
  for (const command of [
    { steer: 1 },
    { steer: -1 },
    { thrust: 0.05 },
    { thrust: -0.05 },
    { lift: 0.05 },
    { lift: -0.04, thrust: 0.03, steer: 1 },
    {},
  ]) {
    const s = berthed();
    const berth = s.ship.pos.clone();
    for (let i = 0; i < 300; i++) step(s, command);
    assert.notEqual(s.ship.moored, null, `${JSON.stringify(command)} cast off`);
    assert.ok(s.ship.pos.distanceTo(berth) < 1e-9);
  }
});

test("just outside the deadband casts off", () => {
  for (const command of [{ thrust: 0.06 }, { thrust: -0.06 }, { lift: 0.06 }, { lift: -0.06 }]) {
    const s = berthed();
    step(s, command);
    assert.equal(s.ship.moored, null, `${JSON.stringify(command)} stayed moored`);
  }
});

test("away from the helm nothing casts off, even through five minutes of wind", () => {
  const s = berthed(false);
  const berth = s.ship.pos.clone();
  for (let i = 0; i < FIVE_MINUTES; i++) step(s, { thrust: 1, lift: 1, x: 1, z: 1 });
  assert.notEqual(s.ship.moored, null);
  assert.ok(s.ship.pos.distanceTo(berth) < 1e-6);
  assert.equal(s.ship.trialRunning, false);
});

test("non-finite helm values do not cast off and never produce NaN", () => {
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "1", null]) {
    const s = berthed();
    for (let i = 0; i < 120; i++) step(s, { thrust: bad, lift: bad, steer: bad });
    assert.notEqual(s.ship.moored, null, `${String(bad)} cast off`);
    assert.ok(Number.isFinite(s.ship.pos.x + s.ship.pos.y + s.ship.pos.z));
  }
});

test("a huge finite command casts off as full thrust, not faster", () => {
  const huge = berthed();
  const full = berthed();
  for (let i = 0; i < 120; i++) {
    step(huge, { thrust: 1e300, lift: -1e300 });
    step(full, { thrust: 1, lift: -1 });
  }
  assert.equal(huge.ship.moored, null);
  assert.equal(json(huge), json(full));
  assert.ok(Number.isFinite(huge.ship.vel.length()));
});

test("helm cast-off is deterministic", () => {
  const run = () => {
    const s = berthed();
    for (let i = 0; i < 600; i++)
      step(s, {
        thrust: i < 30 ? 0 : 0.8,
        steer: i % 120 < 60 ? 0.5 : -0.5,
        lift: i > 300 ? 0.5 : 0,
      });
    return json(s);
  };
  assert.equal(run(), run());
});

test("a cast-off tick with debris in flight and a part breaking is deterministic", () => {
  // A built hull at the helm, berthed, with one body already shed and a second
  // part breaking on the same tick the pilot throttles up.
  const prepare = () => {
    const s = createState();
    s.ship.wind.set(WIND.x, 0, WIND.z);
    install(s, example(false), true);
    assert.equal(moor(s), true);
    toggleHelm(s);
    s.ship.parts[cell(0, 1)].health = 0;
    step(s, {});
    s.ship.parts[cell(0, -1)].health = 0;
    return s;
  };
  const byThrottle = prepare();
  const byKey = prepare();
  assert.equal(byThrottle.ship.debris.length, 1);
  step(byThrottle, { thrust: 1 });
  unmoor(byKey);
  step(byKey, { thrust: 1 });
  assert.equal(byThrottle.ship.moored, null);
  assert.equal(byThrottle.piloting, true);
  assert.deepEqual(
    byThrottle.ship.debris.map((b) => b.id),
    [0, 1],
  );
  // Same tick as pressing G first: the trial clock and flight already ran.
  assert.equal(byThrottle.ship.trialTime, byKey.ship.trialTime);
  assert.ok(byThrottle.ship.trialTime > 0);
  assert.equal(json(byThrottle), json(byKey));
  const again = prepare();
  step(again, { thrust: 1 });
  assert.equal(json(again), json(byThrottle));
});
