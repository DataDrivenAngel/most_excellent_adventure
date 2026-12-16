import assert from "node:assert/strict";
import test from "node:test";
import { sailTerm, sumTerms, TERMS, thrustTerm } from "../src/flight.js";
import { bare } from "../src/hull.js";
import { stats } from "../src/parts.js";
import { createState } from "../src/sim.js";

const term = (fx, fy, fz, tx, ty, tz) => ({
  force: { x: fx, y: fy, z: fz },
  torque: { x: tx, y: ty, z: tz },
});

test("the force seam names thrust, lift and sail", () => {
  assert.deepEqual(TERMS, ["thrust", "lift", "sail"]);
});

test("missing and null terms contribute zero", () => {
  const none = term(0, 0, 0, 0, 0, 0);
  assert.deepEqual(sumTerms({}), none);
  assert.deepEqual(sumTerms({ thrust: null, lift: undefined, sail: null }), none);
});

test("terms add force and torque component by component", () => {
  const total = sumTerms({
    thrust: term(100, 0, 0, 0, 5, 0),
    lift: term(0, 900, 0, 1, 0, 0),
    sail: term(-30, 0, 40, 2, -3, 4),
  });
  assert.deepEqual(total, term(70, 900, 40, 3, 2, 4));
});

test("terms outside the named set are ignored", () => {
  assert.deepEqual(sumTerms({ rocket: term(1e6, 0, 0, 0, 0, 0) }), term(0, 0, 0, 0, 0, 0));
});

test("thrust pushes along the bow with the smoothed drive", () => {
  const { ship } = createState();
  const handling = stats(ship.parts);
  ship.drive = 0.5;
  const thrust = thrustTerm(ship, handling);
  assert.equal(thrust.force.x, 0.5 * handling.acceleration * handling.mass);
  assert.deepEqual([thrust.force.y, thrust.force.z], [0, 0]);
});

test("the sail contributes nothing without wind or a mast", () => {
  const calm = createState().ship;
  assert.equal(sailTerm(calm), null);
  const unrigged = createState().ship;
  unrigged.parts = bare();
  unrigged.wind.set(6, 0, 0);
  assert.equal(sailTerm(unrigged), null);
});

test("a following wind drives the starter straight ahead", () => {
  const { ship } = createState();
  ship.wind.set(6, 0, 0);
  const sail = sailTerm(ship);
  assert.ok(sail.force.x > 0);
  assert.equal(sail.force.y, 0);
  assert.ok(Math.abs(sail.force.z) < 1e-9);
});

test("the sail term is horizontal, ship-local and carries no torque yet", () => {
  // Air moving to starboard pushes the hull to starboard (+Z), mirrored for port.
  for (const side of [1, -1]) {
    const { ship } = createState();
    ship.yaw = 0.7;
    // A beam wind in ship axes, rotated into world axes for this heading.
    ship.wind.set(6 * Math.sin(ship.yaw) * side, 0, 6 * Math.cos(ship.yaw) * side);
    const sail = sailTerm(ship);
    assert.equal(sail.force.y, 0);
    assert.ok(Math.sign(sail.force.z) === side, `side ${side}: ${sail.force.z}`);
    assert.deepEqual(sail.torque, { x: 0, y: 0, z: 0 });
  }
});

test("an unreadable sail setting cannot make the sail force NaN", () => {
  const sail = (reef, trim) => {
    const { ship } = createState();
    ship.wind.set(-4.2, 0, 4.2);
    ship.reef = reef;
    ship.sailTrim = trim;
    return sailTerm(ship);
  };
  for (const bad of [Number.NaN, Infinity, -Infinity]) {
    const furled = sail(bad, 0.3);
    assert.deepEqual([furled.force.x, furled.force.z], [0, 0]); // unreadable reef furls the sail
    const sheeted = sail(1, bad);
    assert.deepEqual(sheeted.force, sail(1, 0).force); // unreadable trim sheets it to the hull
  }
  assert.deepEqual(sail(5, 0.3).force, sail(1, 0.3).force); // reef clamps to [0, 1]
  assert.deepEqual(sail(1, 9).force, sail(1, Math.PI / 2).force); // trim clamps to ±π/2
});
