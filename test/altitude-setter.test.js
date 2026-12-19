import assert from "node:assert/strict";
import test from "node:test";
import * as gauges from "../src/gauges.js";
import * as sim from "../src/sim.js";

// One validated way to set or clear the altitude hold, one flight band, and the
// HUD hold text as a pure function of sim state. Namespace imports keep each
// test failing on its own assertion while an export is missing.

const { createState, step, toggleHelm } = sim;

// The - / = keys in game.js: step the hold 5 m from the target, or from the
// ship's altitude when the hold is off.
function press(state, up) {
  const current = state.ship.altitudeTarget ?? state.ship.altitude;
  sim.setAltitudeTarget(state, current + (up ? 5 : -5));
}

function moored(altitude = 2) {
  const s = createState();
  s.ship.altitude = altitude;
  s.ship.pos.y = altitude;
  s.ship.moored = { x: s.ship.pos.x, y: s.ship.pos.y, z: s.ship.pos.z };
  toggleHelm(s);
  return s;
}

test("the flight band is exported as named constants", () => {
  assert.equal(sim.ALTITUDE_FLOOR, -12);
  assert.equal(sim.ALTITUDE_CEILING, 12);
});

test("six = presses while moored store the ceiling and the HUD says so", () => {
  const s = moored();
  for (let i = 0; i < 6; i++) press(s, true);
  for (let i = 0; i < 10; i++) step(s, {});
  assert.equal(s.ship.altitudeTarget, sim.ALTITUDE_CEILING);
  assert.equal(gauges.formatHold(s.ship), "12 m");
  // Pressing - from the ceiling steps down from what the sim holds, not from 32.
  press(s, false);
  assert.equal(s.ship.altitudeTarget, 7);
  for (let i = 0; i < 8; i++) press(s, false);
  assert.equal(s.ship.altitudeTarget, sim.ALTITUDE_FLOOR);
});

test("the setter stores a finite number clamped to the band", () => {
  const s = createState();
  for (const [value, stored] of [
    [5, 5],
    [3.7, 3.7],
    [-0.25, -0.25],
    [12, 12],
    [12.0001, 12],
    [1e308, 12],
    [-50, -12],
    [-Number.MAX_VALUE, -12],
  ]) {
    sim.setAltitudeTarget(s, value);
    assert.equal(s.ship.altitudeTarget, stored, `value ${value}`);
  }
});

test("a missing, non-finite or non-number value switches the hold off", () => {
  for (const bad of [
    null,
    undefined,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    "5",
    {},
    [],
    true,
  ]) {
    const s = createState();
    toggleHelm(s);
    sim.setAltitudeTarget(s, 5);
    step(s, { lift: 1 }); // overriding the hold: the manual flag is set
    assert.equal(s.ship.altitudeManual, true);
    sim.setAltitudeTarget(s, bad);
    assert.equal(s.ship.altitudeTarget, null, `value ${String(bad)} kept the hold`);
    assert.equal(s.ship.altitudeManual, false);
    assert.equal(gauges.formatHold(s.ship), "off");
    step(s, {});
    assert.ok(Number.isFinite(s.ship.altitude));
  }
});

test("the setter result survives a JSON round trip", () => {
  for (const value of [5, 3.7, 1e308, -50, Number.NaN, "5", null]) {
    const s = createState();
    sim.setAltitudeTarget(s, value);
    const { altitudeTarget, altitudeManual } = s.ship;
    const copy = JSON.parse(JSON.stringify({ altitudeTarget, altitudeManual }));
    assert.deepEqual(copy, { altitudeTarget, altitudeManual }, `value ${String(value)}`);
  }
});

test("mooring clears the manual flag so no stale override is left in state", () => {
  const s = createState();
  toggleHelm(s);
  s.ship.altitudeTarget = 3; // a plain write, so this test does not need the setter
  for (let i = 0; i < 20; i++) step(s, { lift: 1 });
  assert.equal(s.ship.altitudeManual, true);
  s.ship.moored = { x: s.ship.pos.x, y: s.ship.pos.y, z: s.ship.pos.z };
  step(s, {}); // a neutral tick: lift at the helm would cast off instead
  assert.equal(s.ship.altitudeManual, false);
  assert.equal(gauges.formatHold(s.ship), `${Math.round(s.ship.altitudeTarget)} m`);
});

test("formatHold reads off, manual or the held height", () => {
  assert.equal(gauges.formatHold({ altitudeTarget: null, altitudeManual: false }), "off");
  assert.equal(gauges.formatHold({ altitudeTarget: undefined }), "off");
  assert.equal(gauges.formatHold({ altitudeTarget: 5, altitudeManual: true }), "manual");
  assert.equal(gauges.formatHold({ altitudeTarget: 5, altitudeManual: false }), "5 m");
  assert.equal(gauges.formatHold({ altitudeTarget: 7.999999999999986 }), "8 m");
  assert.equal(gauges.formatHold({ altitudeTarget: -11.6 }), "-12 m");
  assert.equal(gauges.formatHold({ altitudeTarget: -0.4 }), "0 m");
});

test("formatHold never prints a height the sim cannot hold", () => {
  assert.equal(gauges.formatHold({ altitudeTarget: 32 }), "12 m");
  assert.equal(gauges.formatHold({ altitudeTarget: -400 }), "-12 m");
  assert.equal(gauges.formatHold({ altitudeTarget: Number.NaN }), "off");
  assert.equal(gauges.formatHold({ altitudeTarget: Number.POSITIVE_INFINITY }), "off");
  assert.equal(gauges.formatHold({ altitudeTarget: "5" }), "off");
  // A hold being overridden still reads manual, even with a bad stored value.
  assert.equal(gauges.formatHold({ altitudeTarget: 40, altitudeManual: true }), "manual");
});

test("the HUD reads the hold the sim flies through hold, manual and off", () => {
  const s = createState();
  toggleHelm(s);
  press(s, true);
  step(s, {});
  assert.equal(gauges.formatHold(s.ship), "5 m");
  for (let i = 0; i < 30; i++) step(s, { lift: -1 });
  assert.equal(gauges.formatHold(s.ship), "manual");
  step(s, {});
  assert.equal(gauges.formatHold(s.ship), `${Math.round(s.ship.altitude)} m`);
  sim.setAltitudeTarget(s, null);
  step(s, {});
  assert.equal(gauges.formatHold(s.ship), "off");
});

test("formatHold reads off for a missing target even with a stale manual flag", () => {
  // Only a restored or hand-written snapshot reaches this; the hold is off.
  for (const altitudeTarget of [null, undefined, Number.NaN, "5"])
    assert.equal(gauges.formatHold({ altitudeTarget, altitudeManual: true }), "off");
});

test("a negative zero target is stored as zero and round-trips exactly", () => {
  const s = createState();
  sim.setAltitudeTarget(s, -0);
  assert.ok(Object.is(s.ship.altitudeTarget, 0), "stored -0");
  toggleHelm(s);
  step(s, {});
  assert.ok(Object.is(s.ship.altitudeTarget, 0), "the hold tick kept -0");
  const copy = JSON.parse(JSON.stringify(s.ship.altitudeTarget));
  assert.ok(Object.is(copy, s.ship.altitudeTarget));
  // A -0 written straight into state is normalized by the next tick as well.
  s.ship.altitudeTarget = -0;
  step(s, {});
  assert.ok(Object.is(s.ship.altitudeTarget, 0), "fly kept a raw -0");
});

test("a raw hold target outside the band is normalised on a moored tick", () => {
  // A restored or hand-built state can carry any target; the moored tick must
  // apply the same rule as flight, so the HUD never reads a height like 50 m.
  const cases = [
    [50, sim.ALTITUDE_CEILING, "12 m"],
    [-50, sim.ALTITUDE_FLOOR, "-12 m"],
    [Number.NaN, null, "off"],
    ["abc", null, "off"],
  ];
  for (const piloting of [true, false]) {
    for (const [raw, expected, readout] of cases) {
      const s = moored();
      s.piloting = piloting;
      s.ship.altitudeTarget = raw;
      step(s, {});
      assert.ok(s.ship.moored, "stayed moored");
      assert.equal(s.ship.altitudeTarget, expected, `raw ${String(raw)}`);
      assert.equal(gauges.formatHold(s.ship), readout, `readout for ${String(raw)}`);
    }
  }
});
