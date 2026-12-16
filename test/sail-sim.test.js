import assert from "node:assert/strict";
import test from "node:test";
import { createState, step, toggleHelm } from "../src/sim.js";

// Sail wiring (Round 4) + refinements (Round 5): a set wind and a raised mast
// produce a sail force. Drag drives a dead run (downwind), lift drives a reach;
// the along-heading part is forward drive and the cross part is leeway. Zero
// wind contributes no force. The starter rig counts as a mast, so the starter
// hull (yaw 0, forward +x, starboard +z) sails. All runs are deterministic.

// Sail for 4 seconds with the engines off at yaw 0 and return the ship's
// horizontal velocity. At yaw 0, vel.x is forward drive and vel.z is leeway.
function sailVelocity(windX, windZ) {
  const state = createState();
  // Wind is a 3D vector with Y up; the horizontal breeze lives in X and Z.
  state.ship.wind.set(windX, 0, windZ);
  toggleHelm(state);
  for (let i = 0; i < 240; i++) step(state, { thrust: 0 });
  return { x: state.ship.vel.x, z: state.ship.vel.z };
}

const forwardSpeed = (windX, windZ) => sailVelocity(windX, windZ).x;

test("no wind contributes no sail force", () => {
  // The default state has zero wind; the hull does not drift at all.
  const v = sailVelocity(0, 0);
  assert.equal(v.x, 0);
  assert.equal(v.z, 0);
});

test("a dead run drives the hull downwind with the engines off", () => {
  // Wind from dead astern (toward +x, the heading): drag drives the hull
  // forward. This is the Round-4 quirk fixed - the old model gave ~0 here.
  assert.ok(forwardSpeed(6, 0) > 0.1);
});

test("a quarter reach drives the hull forward with the engines off", () => {
  // Wind off the forward quarter: lift produces real forward speed.
  assert.ok(forwardSpeed(-6 / Math.SQRT2, 6 / Math.SQRT2) > 0.05);
});

test("head-to-wind gives about no useful thrust", () => {
  // Wind straight on the bow (aoa PI): lift and drag both vanish, no thrust.
  const v = sailVelocity(-6, 0);
  assert.ok(Math.abs(v.x) < 0.02);
});

test("a sail under a beam wind makes measurable leeway across the heading", () => {
  // Pure crosswind: no forward drive, but the cross-track sail force pushes the
  // hull sideways (leeway). The drift sign follows the wind's side.
  const starboard = sailVelocity(0, 6);
  assert.ok(Math.abs(starboard.x) < 0.02); // no forward drive on a dead beam
  assert.ok(starboard.z > 0.03); // measurable leeway to +z
  const port = sailVelocity(0, -6);
  assert.ok(port.z < -0.03); // mirrored leeway to -z
});

test("a reach both drives forward and makes leeway at once", () => {
  const v = sailVelocity(-6 / Math.SQRT2, 6 / Math.SQRT2);
  assert.ok(v.x > 0.05); // forward drive
  assert.ok(Math.abs(v.z) > 0.03); // leeway at the same time
});

test("a quarter reach drives harder forward than head-to-wind or a dead beam", () => {
  const quarter = forwardSpeed(-6 / Math.SQRT2, 6 / Math.SQRT2);
  const head = forwardSpeed(-6, 0);
  const beam = forwardSpeed(0, 6);
  assert.ok(quarter > head);
  assert.ok(quarter > beam);
});

test("the sail force is deterministic for a fixed wind", () => {
  assert.deepEqual(
    sailVelocity(-6 / Math.SQRT2, 6 / Math.SQRT2),
    sailVelocity(-6 / Math.SQRT2, 6 / Math.SQRT2),
  );
});

// Round 6 Step 1: sail trim and reef. Trim offsets the sail chord from the
// heading; reef scales the working sail area. Defaults (trim 0, reef 1) must
// reproduce the plain sail result; zero wind still gives zero force.
function sailWith(windX, windZ, opts = {}) {
  const state = createState();
  state.ship.wind.set(windX, 0, windZ);
  if (opts.trim !== undefined) state.ship.sailTrim = opts.trim;
  if (opts.reef !== undefined) state.ship.reef = opts.reef;
  toggleHelm(state);
  for (let i = 0; i < 240; i++) step(state, { thrust: 0 });
  return { x: state.ship.vel.x, z: state.ship.vel.z };
}

test("sail defaults (trim 0, reef 1) reproduce the plain sail result", () => {
  const plain = sailWith(-6 / Math.SQRT2, 6 / Math.SQRT2);
  const explicit = sailWith(-6 / Math.SQRT2, 6 / Math.SQRT2, { trim: 0, reef: 1 });
  assert.deepEqual(explicit, plain);
});

test("trimming the sail changes the resulting velocity", () => {
  const base = sailWith(-6 / Math.SQRT2, 6 / Math.SQRT2);
  const trimmed = sailWith(-6 / Math.SQRT2, 6 / Math.SQRT2, { trim: 0.5 });
  // A different sheet angle gives a measurably different drive.
  assert.ok(Math.abs(trimmed.x - base.x) > 0.05);
});

test("reefing reduces the drive without reversing it", () => {
  const full = sailWith(6, 0, { reef: 1 }).x; // dead run, pure drive
  const half = sailWith(6, 0, { reef: 0.5 }).x;
  const storm = sailWith(6, 0, { reef: 0.2 }).x;
  assert.ok(full > half && half > storm); // less sail -> less drive
  assert.ok(storm > 0); // still some drive, not reversed
});

test("reefing to a sliver still leaves zero wind force-free", () => {
  const v = sailWith(0, 0, { reef: 0.2, trim: 0.5 });
  assert.equal(v.x, 0);
  assert.equal(v.z, 0);
});
