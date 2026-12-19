import assert from "node:assert/strict";
import test from "node:test";
import * as sim from "../src/sim.js";
import { docks } from "../src/terrain.js";

// Dock repair (H), its guide line and the Shipyard opened off deck are for a
// dock berth only. A shore berth holds the ship the same way but has no yard.

test("repair and the Shipyard need a dock berth, not a shore", () => {
  const free = sim.createState();
  assert.equal(sim.atDock(free.ship), false, "not moored");

  const dock = sim.createState();
  assert.equal(sim.moor(dock), true);
  assert.equal(dock.ship.moored.kind, "dock");
  assert.equal(sim.atDock(dock.ship), true, "dock berth");

  const legacy = sim.createState();
  assert.equal(sim.moor(legacy), true);
  legacy.ship.moored = { x: legacy.ship.pos.x, y: legacy.ship.pos.y, z: legacy.ship.pos.z };
  assert.equal(sim.atDock(legacy.ship), true, "berth saved before shores");

  const shore = sim.createState();
  shore.ship.pos.set(docks[0].x + 5, docks[0].y, docks[0].z + 3);
  assert.equal(sim.moor(shore), true);
  assert.equal(shore.ship.moored.kind, "shore");
  assert.equal(sim.atDock(shore.ship), false, "shore berth");
});

test("atDock answers false for a missing ship", () => {
  for (const ship of [undefined, null, {}]) assert.equal(sim.atDock(ship), false);
});

test("a berth with any other kind is not at a dock, wherever it is", () => {
  for (const kind of ["x", 5, "Shore", ["shore"], {}, null, Number.NaN]) {
    const s = sim.createState();
    s.ship.pos.set(docks[0].x + 5, docks[0].y, docks[0].z + 3);
    assert.equal(sim.moor(s), true);
    s.ship.moored.kind = kind;
    assert.equal(sim.atDock(s.ship), false, `kind ${JSON.stringify(kind)}`);
  }
});
