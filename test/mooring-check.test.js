import assert from "node:assert/strict";
import test from "node:test";
import * as prompt from "../src/moor-prompt.js";
import { dockPost } from "../src/mooring-layout.js";
import * as parts from "../src/parts.js";
import * as sim from "../src/sim.js";
import { docks } from "../src/terrain.js";

// mooringCheck(state) is the one mooring rule, read by moor() and by the HUD.
// It reads state only and returns plain data. Namespace import, so each test
// fails on its own assertion while the export is missing.

const { createState } = sim;
const home = docks[0];
const post = dockPost(0);

function at(x, y, z, vel = [0, 0, 0]) {
  const s = createState();
  s.ship.pos.set(x, y, z);
  s.ship.vel.set(...vel);
  return s;
}

test("a slow ship inside the dock radius and height limit is ok", () => {
  const check = sim.mooringCheck(at(home.x + 1, home.y + 2, home.z, [1, 0, 0]));
  assert.deepEqual(check, {
    ok: true,
    reason: "ok",
    dock: 0,
    radius: home.r,
    distance: 1,
    rise: 2,
    speed: 1,
    kind: "dock",
    anchor: { x: post.x, y: post.y + post.height, z: post.z },
  });
});

// The far rows lie south of dock 0 (toward -z), out of reach of island 0's
// shore, which is in reach east, west and north of the dock.
test("each failed limit has its own reason, checked in moor()'s order", () => {
  const cases = [
    [at(home.x, home.y, home.z - 5), "far"],
    [at(home.x, home.y + 9, home.z - 5, [9, 0, 0]), "far"],
    [at(home.x, home.y + 4.5, home.z), "height"],
    [at(home.x, home.y - 4.5, home.z, [9, 0, 0]), "height"],
    [at(home.x, home.y, home.z, [3.5, 0, 0]), "fast"],
    [at(home.x + 4, home.y + 4, home.z, [3, 0, 0]), "ok"], // every limit is inclusive
  ];
  for (const [state, reason] of cases) {
    const check = sim.mooringCheck(state);
    assert.equal(check.reason, reason);
    assert.equal(check.ok, reason === "ok");
  }
});

test("rise is signed (ship minus dock) and distance is horizontal", () => {
  const above = sim.mooringCheck(at(home.x + 3, home.y + 6, home.z - 4));
  assert.equal(above.rise, 6);
  assert.equal(above.distance, 5);
  assert.equal(sim.mooringCheck(at(home.x, home.y - 6, home.z)).rise, -6);
});

test("the nearest dock is reported by its index in docks", () => {
  const second = docks[1];
  const check = sim.mooringCheck(at(second.x + 1, second.y, second.z));
  assert.equal(check.dock, 1);
  assert.equal(check.ok, true);
  assert.equal(docks[check.dock], second);
});

test("a moored ship reports moored, with the berth geometry", () => {
  const s = at(home.x, home.y, home.z);
  assert.equal(sim.moor(s), true);
  const check = sim.mooringCheck(s);
  assert.equal(check.reason, "moored");
  assert.equal(check.ok, false);
  assert.equal(check.dock, 0);
  assert.equal(check.distance, 0);
});

const INVALID = {
  ok: false,
  reason: "invalid",
  dock: null,
  radius: null,
  distance: null,
  rise: null,
  speed: null,
  kind: null,
  anchor: null,
};

// A non-finite position or speed is never ok, even beside a dock: a NaN height
// or speed slips past every "greater than limit" test.
function invalidShips() {
  return [
    ["x NaN", at(Number.NaN, 0, 0)],
    ["y NaN", at(home.x, Number.NaN, home.z)],
    ["z Infinity", at(home.x, home.y, Number.POSITIVE_INFINITY)],
    ["y -Infinity", at(home.x, Number.NEGATIVE_INFINITY, home.z)],
    ["speed NaN", at(home.x, home.y, home.z, [Number.NaN, 0, 0])],
    ["speed Infinity", at(home.x, home.y, home.z, [0, Number.POSITIVE_INFINITY, 0])],
  ];
}

test("a ship with a non-finite position or speed reports invalid as plain data", () => {
  for (const [label, s] of invalidShips()) {
    const check = sim.mooringCheck(s);
    assert.deepEqual(check, INVALID, label);
    assert.deepEqual(JSON.parse(JSON.stringify(check)), check, label);
  }
});

test("moor() refuses a non-finite ship and changes nothing", () => {
  for (const [label, s] of invalidShips()) {
    const before = JSON.stringify(s);
    assert.equal(sim.moor(s), false, label);
    assert.equal(s.ship.moored, null, label);
    assert.equal(JSON.stringify(s), before, label);
  }
});

test("the prompt and button show nothing for a non-finite ship", () => {
  for (const [label, s] of invalidShips()) {
    s.piloting = true;
    const check = sim.mooringCheck(s);
    for (const touch of [false, true])
      assert.equal(prompt.mooringPrompt(s, check, touch), null, label);
    assert.equal(prompt.mooringButton(s, check), null, label);
  }
});

test("mooringCheck reads state and never writes it", () => {
  for (const state of [
    at(home.x, home.y, home.z, [9, 0, 0]),
    at(home.x, home.y, home.z),
    at(home.x + 50, 0, 0),
  ]) {
    const before = JSON.stringify(state);
    sim.mooringCheck(state);
    assert.equal(JSON.stringify(state), before);
  }
});

test("moor() succeeds exactly when mooringCheck says ok", () => {
  for (const dx of [-5, -4, 0, 3, 4.5])
    for (const dy of [-5, -4, 0, 4, 4.2])
      for (const speed of [0, 2, 2.2, 8]) {
        const s = at(home.x + dx, home.y + dy, home.z, [speed, 0, 0]);
        const { ok } = sim.mooringCheck(s);
        assert.equal(sim.moor(s), ok, `dx ${dx} dy ${dy} speed ${speed}`);
      }
});

// One number for "slow enough not to be hurt" and "slow enough to moor".
test("the moor speed limit is the speed below which a contact costs no health", () => {
  for (const [speed, reason] of [
    [2.9, "ok"],
    [3, "ok"],
    [3.1, "fast"],
  ]) {
    const check = sim.mooringCheck(at(home.x, home.y, home.z, [speed, 0, 0]));
    assert.equal(check.reason, reason, `speed ${speed}`);
  }
  assert.equal(parts.HARMLESS_SPEED, 3);
  const hull = () => ({ hull: { type: "hull", health: 100 } });
  const soft = hull();
  parts.damage(soft, { part: "hull", speed: parts.HARMLESS_SPEED });
  assert.equal(soft.hull.health, 100);
  const hard = hull();
  parts.damage(hard, { part: "hull", speed: 3.1 + 1 });
  assert.ok(hard.hull.health < 100);
});
