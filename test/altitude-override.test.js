import assert from "node:assert/strict";
import test from "node:test";
import { starter, stats } from "../src/parts.js";
import { createState, DT, step, toggleHelm } from "../src/sim.js";

// Altitude hold with manual override (control-wheel steering). A lift command
// outside a small deadband always beats the hold. When the pilot lets go, the
// hold re-captures at the altitude the ship reached. All transitions are
// decided inside the sim from state and command, so they replay exactly.

// The starter has no lift pods, so its climb rate is the plain hover rate.
const RATE = stats(starter()).climb * DT; // metres of altitude per tick at full lift
const EPS = 1e-9;

function helm(target, altitude = 0) {
  const s = createState();
  s.ship.altitude = altitude;
  s.ship.pos.y = altitude;
  s.ship.altitudeTarget = target;
  toggleHelm(s);
  return s;
}

// Step once and check the continuity bound: altitude never moves more than the
// normal climb rate in one tick, whatever the transition.
function tick(s, lift) {
  const before = s.ship.altitude;
  step(s, { lift });
  const moved = Math.abs(s.ship.altitude - before);
  assert.ok(moved <= stats(s.ship.parts).climb * DT + EPS, `jumped ${moved} m in one tick`);
}

function hold(s, lift, ticks) {
  for (let i = 0; i < ticks; i++) tick(s, lift);
}

test("a manual climb overrides the hold and passes the old target", () => {
  const held = helm(5, 5);
  const free = helm(null, 5);
  hold(held, 0, 30);
  assert.ok(Math.abs(held.ship.altitude - 5) < EPS);
  hold(free, 0, 30);
  for (let i = 0; i < 60; i++) {
    tick(held, 1);
    tick(free, 1);
    // Same rate and clamps as flying with the hold off.
    assert.ok(Math.abs(held.ship.altitude - free.ship.altitude) < EPS);
    assert.equal(held.ship.altitudeManual, true);
  }
  assert.ok(held.ship.altitude > 5 + 50 * RATE, `stuck at ${held.ship.altitude}`);
});

test("a manual descent overrides the hold and goes below the old target", () => {
  const s = helm(5, 5);
  hold(s, 0, 30);
  hold(s, -1, 60);
  assert.ok(Math.abs(s.ship.altitude - (5 - 60 * RATE)) < EPS, `at ${s.ship.altitude}`);
  assert.equal(s.ship.altitudeManual, true);
});

test("releasing the lift command re-captures the hold where the ship is", () => {
  const s = helm(5, 5);
  hold(s, 0, 30);
  hold(s, 1, 30);
  const released = s.ship.altitude;
  assert.ok(released > 5 + 25 * RATE, "the manual climb did not take effect");
  // Five seconds hands-off: the ship stays where the pilot left it.
  for (let i = 0; i < 300; i++) {
    tick(s, 0);
    assert.ok(Math.abs(s.ship.altitude - released) < EPS, `drifted to ${s.ship.altitude}`);
    assert.equal(s.ship.altitudeManual, false);
  }
  assert.ok(Math.abs(s.ship.altitudeTarget - released) < EPS);
  // The hull itself settles on the new altitude, within the hover bob.
  assert.ok(Math.abs(s.ship.pos.y - released) < 0.6, `hull at ${s.ship.pos.y}`);
});

test("rapid alternation between manual and hold never jumps", () => {
  // With the hold on, neutral holds and full lift flies manually, so every tick
  // must match a ship with the hold off flying the same commands.
  const pattern = [1, 1, 0, -1, 0, 0, 1, -1, -1, 0, 1, 0];
  const held = helm(3, 3);
  const free = helm(null, 3);
  for (let i = 0; i < 600; i++) {
    const lift = pattern[i % pattern.length] * (i % 37 < 20 ? 1 : 0);
    tick(held, lift);
    tick(free, lift);
    assert.ok(Math.abs(held.ship.altitude - free.ship.altitude) < EPS, `tick ${i}`);
  }
  assert.ok(Math.abs(held.ship.altitudeTarget - held.ship.altitude) < EPS);
});

test("a lift command inside the deadband does not disturb the hold", () => {
  // Analog noise from the touch stick must not cancel a hold.
  for (const noise of [0.05, -0.05, 0.02, -0.0001]) {
    const s = helm(5, 3);
    hold(s, noise, 120);
    assert.ok(Math.abs(s.ship.altitude - 5) < EPS, `noise ${noise} moved the hold`);
    assert.equal(s.ship.altitudeTarget, 5);
    assert.notEqual(s.ship.altitudeManual, true);
  }
});

test("a lift command just outside the deadband takes over from the hold", () => {
  for (const command of [0.06, -0.06]) {
    const s = helm(5, 5);
    hold(s, command, 60);
    const expected = 5 + 60 * command * RATE;
    assert.ok(Math.abs(s.ship.altitude - expected) < EPS, `${command}: ${s.ship.altitude}`);
    assert.ok(Math.abs(s.ship.altitudeTarget - s.ship.altitude) < EPS);
    assert.equal(s.ship.altitudeManual, true);
  }
});

test("a lift command away from the helm does not override the hold", () => {
  const s = helm(5, 3);
  toggleHelm(s); // leave the helm: the ship flies hands-off
  assert.equal(s.piloting, false);
  hold(s, 1, 120);
  assert.ok(Math.abs(s.ship.altitude - 5) < EPS);
  assert.equal(s.ship.altitudeTarget, 5);
  assert.notEqual(s.ship.altitudeManual, true);
});

test("leaving the helm mid-climb re-captures where the pilot left it", () => {
  const s = helm(5, 5);
  hold(s, 1, 30);
  const left = s.ship.altitude;
  toggleHelm(s);
  hold(s, 1, 120); // keys still held, but nobody is at the helm
  assert.ok(Math.abs(s.ship.altitude - left) < EPS);
  assert.notEqual(s.ship.altitudeManual, true);
});

test("a lift command inside the deadband while moored changes neither altitude nor hold", () => {
  // A larger lift command at the helm casts off (helm-cast-off.test.js).
  const s = helm(5, 2);
  s.ship.moored = { x: s.ship.pos.x, y: s.ship.pos.y, z: s.ship.pos.z };
  for (const lift of [0.05, -0.05, 0.02]) hold(s, lift, 30);
  assert.equal(s.ship.altitude, 2);
  assert.equal(s.ship.altitudeTarget, 5);
  assert.notEqual(s.ship.altitudeManual, true);
});

test("switching the hold off restores manual control exactly", () => {
  // A hold at the current altitude with no command leaves the ship exactly as
  // a free ship, so the two runs stay identical until the hold is switched off.
  const held = helm(4, 4);
  const free = helm(null, 4);
  hold(held, 0, 45);
  hold(free, 0, 45);
  held.ship.altitudeTarget = null;
  // With the hold off there is no deadband: even a tiny command moves the ship.
  const commands = [0.03, 1, 0, -0.5, -0.02, 0.7];
  for (const lift of commands) {
    const before = free.ship.altitude;
    hold(held, lift, 20);
    hold(free, lift, 20);
    assert.equal(free.ship.altitude !== before, lift !== 0, `command ${lift}`);
  }
  assert.equal(held.ship.altitudeTarget, null);
  assert.notEqual(held.ship.altitudeManual, true);
  assert.deepEqual(JSON.parse(JSON.stringify(held)), JSON.parse(JSON.stringify(free)));
});

test("the same hold and override inputs give identical state", () => {
  const run = () => {
    const s = helm(6, 2);
    for (let i = 0; i < 480; i++)
      step(s, { thrust: 0.4, steer: 0.2, lift: [0, 1, 0, -1][(i >> 5) % 4] });
    return JSON.stringify(s);
  };
  assert.equal(run(), run());
});

test("the hold fields are plain data that survive a JSON round trip", () => {
  const s = helm(6, 2);
  hold(s, 1, 10);
  const { altitude, altitudeTarget, altitudeManual } = s.ship;
  const copy = JSON.parse(JSON.stringify({ altitude, altitudeTarget, altitudeManual }));
  assert.deepEqual(copy, { altitude, altitudeTarget, altitudeManual });
  assert.equal(typeof altitudeManual, "boolean");
  assert.equal(typeof altitudeTarget, "number");
  assert.equal(createState().ship.altitudeManual, false);
});

test("a corrupt or out-of-band hold target is normalized, never NaN", () => {
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, "5", {}]) {
    const s = helm(bad, 3);
    hold(s, 0, 30);
    assert.equal(s.ship.altitudeTarget, null, `target ${String(bad)} kept`);
    assert.ok(Number.isFinite(s.ship.altitude) && Number.isFinite(s.ship.pos.y));
  }
  // A target past the flight band is stored as the band edge the sim holds.
  const high = helm(50, 11);
  step(high, {});
  assert.equal(high.ship.altitudeTarget, 12);
  const low = helm(-50, -11);
  step(low, {});
  assert.equal(low.ship.altitudeTarget, -12);
});
