import assert from "node:assert/strict";
import test from "node:test";
import { cell, example, lookout } from "../src/hull.js";
import {
  climbLadder,
  createState,
  deckLocal,
  grabLedge,
  install,
  moor,
  step,
  toggleHelm,
} from "../src/sim.js";
import { docks } from "../src/terrain.js";
import { assertPlainState } from "./.helpers/plain-data.js";

// States that seeded play does not reach, put under the JSON-clean walker on
// every tick: a ladder climb up and back down the lookout's ladder, a ledge
// pull-up, and a moor and cast-off. Bodies at rest are walked in
// debris-eviction.test.js. Fixed inputs only.

const LADDER = cell(2, 1, 2);
const LIMIT = 120; // ticks: well past the 1.05 s ladder and 0.7 s ledge climbs

// The vectors a climb holds (known exclusions in .helpers/plain-data.js) as
// plain { x, y, z }, which is what a JSON copy of them gives.
function plainClimb(climb) {
  const out = { ...climb };
  for (const key of ["from", "landing"]) if (climb[key]) out[key] = { ...climb[key] };
  return out;
}

// Steps until the climb ends; on every tick the state is plain and a JSON copy
// of the climb restores it. Returns the ticks the climb took.
function climbOut(s, label, check = () => {}) {
  for (let tick = 1; tick <= LIMIT; tick++) {
    step(s);
    assertPlainState(s, `${label}, tick ${tick}`);
    const { climb } = s.player;
    if (climb === null) return tick;
    check(climb, tick);
    assert.deepStrictEqual(
      JSON.parse(JSON.stringify(climb)),
      plainClimb(climb),
      `${label}, tick ${tick}`,
    );
  }
  assert.fail(`${label}: still climbing after ${LIMIT} ticks`);
}

test("a ladder climb up and back down the lookout is plain data on every tick", () => {
  const s = createState();
  install(s, lookout(), true);
  s.player.pos.set(2, 0, 1); // at the foot of the lookout's ladder
  assertPlainState(s, "at the foot");
  for (const [leg, down] of [
    ["up", false],
    ["down", true],
  ]) {
    climbLadder(s);
    assert.equal(s.player.climb?.down, down, `fixture: the climb ${leg} starts`);
    assertPlainState(s, `${leg}, the grab`);
    const ticks = climbOut(s, leg, (climb, tick) => {
      // known: the walker allows only this sharing (see .helpers/plain-data.js).
      assert.equal(climb.p, s.ship.parts[LADDER], `${leg}, tick ${tick}: the ladder's own record`);
      assert.ok(climb.from, `${leg}, tick ${tick}: the climb holds its start point`);
    });
    assert.ok(ticks > 1, `fixture: the climb ${leg} lasted ${ticks} ticks`);
    const feet = deckLocal(s.ship, s.player.pos);
    assert.ok(s.player.grounded, `${leg}: standing at the end`);
    assert.ok(Math.abs(feet.y - (down ? 0 : 2)) < 0.05, `${leg}: ends at deck height ${feet.y}`);
  }
});

test("a ledge pull-up is plain data on every tick", () => {
  const s = createState();
  s.player.grounded = false;
  s.player.pos.set(0, -0.6, 2.0); // just off the starter deck, as in ledge.test.js
  grabLedge(s);
  assert.ok(s.player.climb?.ledge, "fixture: the ledge is in reach");
  assertPlainState(s, "the grab");
  const ticks = climbOut(s, "ledge", (climb, tick) => {
    assert.ok(climb.landing && climb.from, `ledge, tick ${tick}: the climb holds both points`);
  });
  assert.ok(ticks > 1, `fixture: the pull-up lasted ${ticks} ticks`);
  assert.ok(s.player.grounded, "on the deck at the end");
});

test("a moor and a cast-off in a breeze are plain data on every tick", () => {
  const s = createState();
  const dock = docks[0];
  s.ship.pos.set(dock.x, dock.y, dock.z);
  install(s, example(false), true);
  s.ship.wind.set(3, 0, -2);
  assert.equal(moor(s), true, "fixture: at rest in the berth");
  assertPlainState(s, "on moor");
  for (let tick = 1; tick <= 30; tick++) {
    step(s);
    assertPlainState(s, `moored, tick ${tick}`);
  }
  assert.ok(s.ship.moored, "fixture: still moored");
  toggleHelm(s);
  assert.equal(s.piloting, true, "fixture: at the helm");
  for (let tick = 1; tick <= 60; tick++) {
    step(s, { thrust: 1 });
    assertPlainState(s, `cast off, tick ${tick}`);
  }
  assert.equal(s.ship.moored, null, "fixture: the thrust cast off");
});
