import assert from "node:assert/strict";
import test from "node:test";
import { cell, example, piece, placementError } from "../src/hull.js";
import { liftCapacity, loadWeight, remainingLift } from "../src/lift.js";
import { starter, stats } from "../src/parts.js";
import { createState, DT, liftPods, step, toggleHelm } from "../src/sim.js";

// The lift limit is physics, not a property of one controller. With lift pods
// fitted and the load over capacity, the ship sinks at no less than the deficit
// rate whatever the hold or the pilot asks for, and never gains altitude.

const FLOOR = -12;
const EPS = 1e-9;

// One strong pod on the starter, optionally derated to set the load fraction.
function podHull(health = 100, type = "lift") {
  const parts = starter();
  parts[cell(0, 2)] = piece(type, 0, 2);
  parts[cell(0, 2)].health = health;
  return parts;
}

// Starter plus one light pod: 8000 N of lift against about 10500 N of weight.
const overloaded = () => podHull(100, "liftLight");

function helm(parts, target, altitude = 6) {
  const s = createState();
  s.ship.parts = parts;
  s.ship.altitude = altitude;
  s.ship.pos.y = altitude;
  s.ship.altitudeTarget = target;
  toggleHelm(s);
  return s;
}

// The slowest sink an overloaded hull may have this tick, in metres; zero when
// the pods hold the load. Uses lift.js exactly as the sim does.
function deficitStep(parts) {
  const { mass, climb } = stats(parts);
  const capacity = liftCapacity(liftPods(parts));
  const weight = loadWeight(mass);
  const spare = remainingLift(capacity, weight);
  return spare >= 0 ? 0 : (-spare / weight) * climb * DT;
}

// Step and assert the overloaded ship went down by at least the deficit step,
// or sits on the floor clamp.
function sinkTick(s, lift) {
  const before = s.ship.altitude;
  const least = deficitStep(s.ship.parts);
  step(s, { lift });
  const after = s.ship.altitude;
  assert.ok(Number.isFinite(after), "altitude is not finite");
  assert.ok(after >= FLOOR, `below the floor: ${after}`);
  if (before - least <= FLOOR) assert.equal(after, FLOOR);
  else assert.ok(after <= before - least + EPS, `sank only ${before - after} m (need ${least})`);
}

test("an overloaded hull sinks on hold at, below and above its altitude", () => {
  for (const offset of [0, -3, 3]) {
    const s = helm(overloaded(), 6 + offset);
    for (let i = 0; i < 240; i++) sinkTick(s, 0);
    assert.ok(
      s.ship.altitude < 6 + Math.min(0, offset) - 1,
      `offset ${offset}: ${s.ship.altitude}`,
    );
  }
});

test("an overloaded hull sinks under manual up, neutral and down", () => {
  for (const target of [null, 6]) {
    for (const lift of [1, 0, -1]) {
      const s = helm(overloaded(), target);
      for (let i = 0; i < 240; i++) sinkTick(s, lift);
    }
  }
});

test("a manual descent on an overloaded hull may sink faster than the deficit", () => {
  // The limit only caps the climb; it does not slow a commanded descent.
  const s = helm(overloaded(), null);
  const before = s.ship.altitude;
  step(s, { lift: -1 });
  assert.ok(Math.abs(before - s.ship.altitude - stats(s.ship.parts).climb * DT) < EPS);
});

test("a hull exactly at the lift limit holds and climbs on command", () => {
  // 78.48 % of a 14000 N pod is exactly the 10987.2 N weight of this hull.
  const parts = podHull(78.48);
  assert.equal(liftCapacity(liftPods(parts)), loadWeight(stats(parts).mass));
  const held = helm(parts, 6);
  for (let i = 0; i < 120; i++) step(held, {});
  assert.equal(held.ship.altitude, 6);
  const climbing = helm(podHull(78.48), null);
  for (let i = 0; i < 30; i++) step(climbing, { lift: 1 });
  assert.ok(Math.abs(climbing.ship.altitude - (6 + 30 * stats(parts).climb * DT)) < EPS);
});

test("a hold sinks the tick the ship is overloaded and recovers when unloaded", () => {
  const s = helm(podHull(), 6);
  for (let i = 0; i < 60; i++) step(s, {});
  assert.equal(s.ship.altitude, 6);
  // Load a crate of ore: 812 kg pushes the weight well past the pod's 14000 N.
  const crate = piece("crate", 0, -2);
  crate.contents = [{ item: "ore", qty: 20 }];
  s.ship.parts[cell(0, -2)] = crate;
  assert.ok(deficitStep(s.ship.parts) > 0);
  sinkTick(s, 0);
  assert.ok(s.ship.altitude < 6);
  for (let i = 0; i < 120; i++) sinkTick(s, 0);
  const sunk = s.ship.altitude;
  assert.ok(sunk < 5.5, `only sank to ${sunk}`);
  // Unload: the hold climbs back to its target at no more than the climb rate.
  delete s.ship.parts[cell(0, -2)];
  for (let i = 0; i < 300; i++) {
    const before = s.ship.altitude;
    step(s, {});
    assert.ok(s.ship.altitude >= before - EPS);
    assert.ok(s.ship.altitude - before <= stats(s.ship.parts).climb * DT + EPS);
  }
  assert.equal(s.ship.altitude, 6);
  assert.equal(s.ship.altitudeTarget, 6);
});

test("overloaded means altitude strictly falls until the floor, for any controller", () => {
  const controllers = [
    { target: null, lift: 0 },
    { target: null, lift: 1 },
    { target: null, lift: -1 },
    { target: 6, lift: 0 },
    { target: 0, lift: 0 },
    { target: 12, lift: 0 },
    { target: 6, lift: 1 },
    { target: 6, lift: 0.03 },
  ];
  const { mass } = stats(podHull());
  for (const fraction of [0.01, 0.25, 0.5, 0.75, 0.9, 0.99]) {
    // Derate the pod so capacity is `fraction` of the weight.
    const health = (fraction * loadWeight(mass) * 100) / 14000;
    for (const { target, lift } of controllers) {
      const s = helm(podHull(health), target);
      for (let i = 0; i < 600; i++) {
        const before = s.ship.altitude;
        sinkTick(s, lift);
        if (before > FLOOR)
          assert.ok(s.ship.altitude < before, `fraction ${fraction} ${target}/${lift} tick ${i}`);
      }
    }
  }
});

test("a custom hull with an overloaded light lift pod loses altitude every second", () => {
  // example() is a custom keel hull; one Light lift pod (8000 N) cannot carry it.
  const parts = example();
  const pod = piece("liftLight", 0, 2);
  assert.equal(placementError(parts, pod), "");
  parts[cell(0, 2)] = pod;
  assert.ok(deficitStep(parts) > 0);
  for (const [target, lift] of [
    [12, 0],
    [null, 1],
    [null, 0],
  ]) {
    const s = helm(structuredClone(parts), target);
    for (let second = 0; second < 5; second++) {
      const before = s.ship.altitude;
      for (let i = 0; i < 60; i++) sinkTick(s, lift);
      assert.ok(s.ship.altitude < before, `${target}/${lift} second ${second}`);
    }
  }
});

test("the floor clamp still holds an overloaded hull at -12", () => {
  const s = helm(overloaded(), 12, -11.9);
  for (let i = 0; i < 300; i++) sinkTick(s, 1);
  assert.equal(s.ship.altitude, FLOOR);
});

test("dead or corrupt pods sink at the full rate without NaN", () => {
  for (const health of [0, Number.NaN, -40]) {
    for (const target of [null, 6]) {
      const s = helm(podHull(health), target);
      const rate = stats(s.ship.parts).climb * DT;
      step(s, { lift: 0.5 });
      // No working lift at all: the whole weight is deficit, so the full rate.
      assert.ok(Math.abs(6 - rate - s.ship.altitude) < EPS, `health ${health}: ${s.ship.altitude}`);
      // A part at zero health then breaks away, and a ship with no pods left
      // keeps the no-pod hover. It must stay finite either way.
      assert.equal(liftPods(s.ship.parts).length, 0);
      for (let i = 0; i < 120; i++) step(s, { lift: 0 });
      assert.ok(Number.isFinite(s.ship.altitude) && Number.isFinite(s.ship.pos.y));
    }
  }
});

test("a nearly dead pod stays fitted and sinks the hull to the floor", () => {
  for (const target of [null, 6]) {
    const s = helm(podHull(1), target);
    for (let i = 0; i < 400; i++) sinkTick(s, 1);
    assert.equal(liftPods(s.ship.parts).length, 1);
    assert.equal(s.ship.altitude, FLOOR);
    assert.ok(Number.isFinite(s.ship.pos.y));
  }
});
