import assert from "node:assert/strict";
import test from "node:test";
import { FOUNDER_DELAY } from "../src/founder.js";
import { dockPost } from "../src/mooring-layout.js";
import { atDock, createState, DT, moor, mooringCheck, step, unmoor } from "../src/sim.js";
import { docks, groundAt, islands } from "../src/terrain.js";

// A founder recovers the ship moored at ship.lastDock. A shore berth is not a
// dock, so mooring there leaves lastDock as it was, and a ship that founders
// while tied to a shore comes back at the last dock it moored at, in a dock
// berth of the current shape.

const json = (s) => JSON.stringify(s);
const RECOVERY_TICKS = Math.round(FOUNDER_DELAY / DT) + 2;

// At rest beside island 1's rim, bow along the shore, 4.5 m off the rim and
// 1 m above the top inside it (as in the shore mooring tests).
function besideShore(s) {
  const land = islands[1];
  const a = Math.PI / 32;
  let rim = 0;
  while (
    groundAt(land.x + (rim + 0.05) * Math.cos(a), land.z + (rim + 0.05) * Math.sin(a)) !== null
  )
    rim += 0.05;
  const top = groundAt(land.x + (rim - 1) * Math.cos(a), land.z + (rim - 1) * Math.sin(a));
  s.ship.vel.setScalar(0);
  s.ship.pos.set(land.x + (rim + 4.5) * Math.cos(a), top + 1, land.z + (rim + 4.5) * Math.sin(a));
  s.ship.altitude = top + 1;
  s.ship.yaw = Math.atan2(-Math.cos(a), -Math.sin(a));
}

function atDockPoint(s, index) {
  const dock = docks[index];
  s.ship.vel.setScalar(0);
  s.ship.pos.set(dock.x, dock.y, dock.z);
  s.ship.altitude = dock.y;
}

// Moored at dock 1, cast off, then moored at island 1's shore.
function shoreAfterDock1() {
  const s = createState();
  atDockPoint(s, 1);
  assert.equal(moor(s), true);
  assert.equal(s.ship.lastDock, 1);
  unmoor(s);
  besideShore(s);
  const check = mooringCheck(s);
  assert.equal(check.ok, true, check.reason);
  assert.equal(check.kind, "shore");
  assert.equal(moor(s), true);
  return s;
}

test("a shore moor leaves lastDock as the last dock moored at", () => {
  const s = shoreAfterDock1();
  assert.equal(s.ship.moored.kind, "shore");
  assert.equal(s.ship.lastDock, 1);
});

test("a ship that founders at a shore berth recovers moored in a dock berth at the last dock", () => {
  const s = shoreAfterDock1();
  s.ship.parts.hull.health = 0;
  step(s, {});
  assert.equal(s.ship.foundered?.dock, 1);
  assert.equal(s.ship.moored, null);
  let ticks = 0;
  while (s.ship.foundered && ticks < RECOVERY_TICKS) {
    step(s, {});
    ticks++;
  }
  assert.equal(s.ship.foundered, null, `still foundered after ${ticks} ticks`);
  const dock = docks[1];
  const post = dockPost(1);
  assert.deepEqual(s.ship.moored, {
    x: dock.x,
    y: dock.y,
    z: dock.z,
    kind: "dock",
    anchor: { x: post.x, y: post.y + post.height, z: post.z },
  });
  assert.equal(s.ship.lastDock, 1);
  assert.equal(atDock(s.ship), true);
  assert.equal(s.ship.parts.hull.health, 100);
  assert.equal(mooringCheck(s).reason, "moored");
  assert.deepEqual(s.ship.dockContact, { dock: 1, clear: 0, struck: 0, berthed: true });
});

test("a foundered ship beside a shore is refused as foundered and moor writes nothing", () => {
  const s = createState();
  besideShore(s);
  assert.equal(mooringCheck(s).kind, "shore");
  s.ship.parts.hull.health = 0;
  step(s, {});
  assert.ok(s.ship.foundered);
  s.ship.vel.setScalar(0);
  besideShore(s);
  const check = mooringCheck(s);
  assert.equal(check.ok, false);
  assert.equal(check.reason, "foundered");
  assert.equal(check.kind, "shore");
  const before = json(s);
  assert.equal(moor(s), false);
  assert.equal(json(s), before);
});

test("a state both moored and foundered reads as moored, at a dock and at a shore", () => {
  for (const place of [() => {}, besideShore]) {
    const s = createState();
    place(s);
    assert.equal(moor(s), true);
    s.ship.foundered = { since: s.time, dock: 0 };
    const check = mooringCheck(s);
    assert.equal(check.ok, false);
    assert.equal(check.reason, "moored", s.ship.moored.kind);
  }
});
