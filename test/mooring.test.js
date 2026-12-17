import assert from "node:assert/strict";
import test from "node:test";
import { starter } from "../src/parts.js";
import { createState, install, moor, step, toggleHelm, unmoor } from "../src/sim.js";
import { docks } from "../src/terrain.js";

// Round 6 Step 2: docks and mooring. A ship moored at a dock holds its berth
// against wind and gravity until cast off. Mooring is opt-in (default off), so
// unmoored flight is unchanged. All runs are deterministic.

const dock = docks[0];

// Place a fresh ship at a dock with a given velocity and wind.
function atDock({ vel, wind } = {}) {
  const state = createState();
  state.ship.pos.set(dock.x, dock.y, dock.z);
  if (vel) state.ship.vel.set(vel.x ?? 0, vel.y ?? 0, vel.z ?? 0);
  if (wind) state.ship.wind.set(wind.x ?? 0, wind.y ?? 0, wind.z ?? 0);
  return state;
}

test("a ship moored at a dock holds its berth despite wind and an altitude offset", () => {
  const state = atDock({ wind: { x: 6 } });
  state.ship.altitude = 5; // the hover target disagrees with the berth on purpose
  assert.equal(moor(state), true);
  const berth = state.ship.pos.clone();
  for (let i = 0; i < 600; i++) step(state);
  assert.ok(state.ship.pos.distanceTo(berth) < 1e-9); // no drift
  assert.ok(state.ship.vel.length() < 1e-9); // held still
});

test("mooring is rejected when the ship is moving too fast, without damage", () => {
  const state = atDock({ vel: { x: 10 } });
  assert.equal(moor(state), false);
  assert.equal(state.ship.moored, null);
  // A refused attempt is only refused; dock damage comes from contact.
  for (const part of Object.values(state.ship.parts)) assert.equal(part.health, 100);
});

test("mooring is rejected when no dock is within reach", () => {
  const state = createState();
  state.ship.pos.set(dock.x + 50, dock.y, dock.z); // far from every dock
  assert.equal(moor(state), false);
  assert.equal(state.ship.moored, null);
});

test("unmooring releases the ship and it can fly away under thrust", () => {
  const state = atDock();
  assert.equal(moor(state), true);
  unmoor(state);
  assert.equal(state.ship.moored, null);
  toggleHelm(state);
  for (let i = 0; i < 120; i++) step(state, { thrust: 1 });
  assert.ok(state.ship.pos.x > dock.x + 2); // moved off the berth
  assert.ok(state.ship.vel.length() > 2); // and is under way
});

test("an unmoored ship is the default, so flight is unaffected", () => {
  const state = createState();
  assert.equal(state.ship.moored, null);
});

// Round 7 Step 2: build while moored. The yard pauses the sim, then installs
// the edited parts on close; mooring must survive that and keep the berth when
// the sim resumes. (The build-mode UI gate itself lives in game.js.)
test("refitting while moored keeps the ship moored and at its berth", () => {
  const state = atDock();
  assert.equal(moor(state), true);
  const berth = state.ship.pos.clone();
  install(state, starter(), false); // as closing the yard swaps in the edited hull
  assert.notEqual(state.ship.moored, null); // still moored after the refit
  for (let i = 0; i < 120; i++) step(state);
  assert.ok(state.ship.pos.distanceTo(berth) < 1e-9); // held through and after the build
});
