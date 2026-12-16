import assert from "node:assert/strict";
import test from "node:test";
import { createState, DT, moor, step, unmoor } from "../src/sim.js";
import { docks } from "../src/terrain.js";

// Round 10 Step 3: each trial records its elapsed time and the speed at which it
// docked. Timing starts on leaving a dock and stops on mooring; a new departure
// resets it. Inert for a ship that never docks. Deterministic.

const dock = docks[0];

test("trial time advances during a run and docking speed is recorded on mooring", () => {
  const s = createState();
  s.ship.pos.set(dock.x, dock.y, dock.z);
  assert.equal(moor(s), true); // berth to start
  unmoor(s); // leave the dock -> trial clock starts at 0
  assert.equal(s.ship.trialTime, 0);
  for (let i = 0; i < 60; i++) step(s, {});
  assert.ok(Math.abs(s.ship.trialTime - 60 * DT) < 1e-9); // one second elapsed

  // Re-berth at a chosen arrival speed within the mooring limit.
  s.ship.pos.set(dock.x, dock.y, dock.z);
  s.ship.vel.set(1.5, 0, 0);
  assert.equal(moor(s), true);
  assert.ok(Math.abs(s.ship.dockingSpeed - 1.5) < 1e-9); // speed at mooring recorded
  assert.equal(s.ship.trialRunning, false); // clock stopped
});

test("a new departure resets the trial clock", () => {
  const s = createState();
  s.ship.pos.set(dock.x, dock.y, dock.z);
  moor(s);
  unmoor(s);
  for (let i = 0; i < 30; i++) step(s, {});
  assert.ok(s.ship.trialTime > 0);
  s.ship.pos.set(dock.x, dock.y, dock.z);
  moor(s);
  unmoor(s); // next departure
  assert.equal(s.ship.trialTime, 0);
});

test("a ship that never docks leaves the trial clock inert", () => {
  const s = createState();
  assert.equal(s.ship.trialRunning, false);
  for (let i = 0; i < 100; i++) step(s, {});
  assert.equal(s.ship.trialTime, 0);
  assert.equal(s.ship.dockingSpeed, 0);
});
