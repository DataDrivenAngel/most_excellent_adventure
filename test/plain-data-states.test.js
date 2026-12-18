import assert from "node:assert/strict";
import test from "node:test";
import { FOUNDER_DELAY } from "../src/founder.js";
import { cell, example, lookout } from "../src/hull.js";
import { damage } from "../src/parts.js";
import {
  climbLadder,
  createState,
  DT,
  deckLocal,
  grabLedge,
  install,
  moor,
  reefSail,
  step,
  toggleHelm,
  trimSail,
  unmoor,
} from "../src/sim.js";
import { docks } from "../src/terrain.js";
import { assertPlainState } from "./.helpers/plain-data.js";

// States that seeded play does not reach, put under the JSON-clean walker on
// every tick: a ladder climb up and back down the lookout's ladder, a ledge
// pull-up, a moor and cast-off at a dock and at a shore, and a founder from
// the first tick of the fall to the tick after its recovery. Bodies at rest are
// walked in debris-eviction.test.js. Fixed inputs only.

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

// m: where each kind of berth is tried, the shore one off island 2's north rim.
const BERTHS = { dock: docks[0], shore: { x: 43, y: -2, z: -3 } };

test("a moor and a cast-off in a breeze, at a dock and at a shore, are plain data on every tick", () => {
  for (const [kind, at] of Object.entries(BERTHS)) {
    const s = createState();
    s.ship.pos.set(at.x, at.y, at.z);
    install(s, example(false), true);
    s.ship.wind.set(3, 0, -2);
    assert.equal(moor(s), true, `fixture: at rest in reach of the ${kind}`);
    assert.equal(s.ship.moored.kind, kind, `fixture: moored at the ${kind}`);
    assertPlainState(s, `${kind}, on moor`);
    for (let tick = 1; tick <= 30; tick++) {
      step(s);
      assertPlainState(s, `${kind}, moored, tick ${tick}`);
    }
    assert.ok(s.ship.moored, `fixture: still moored at the ${kind}`);
    toggleHelm(s);
    assert.equal(s.piloting, true, "fixture: at the helm");
    for (let tick = 1; tick <= 60; tick++) {
      step(s, { thrust: 1 });
      assertPlainState(s, `${kind}, cast off, tick ${tick}`);
    }
    assert.equal(s.ship.moored, null, `fixture: the thrust cast off from the ${kind}`);
  }
});

// The trim and reef keys with steps a key handler or a bad save could send: a
// foundered ship ignores them, a sound one ignores the non-finite steps.
const TRIM_STEPS = [0.05, -0.3, Number.NaN, Number.POSITIVE_INFINITY, -2, 0.7];
// Fall tick the ladder is grabbed on: the lookout founders where it starts and
// is recovered on fall tick 178, so the 1.05 s climb is still on then.
const GRAB_TICK = 150;

// Every part hit hard at once: the root at 0 founders the ship on the next tick,
// with the other parts' debris in flight.
function wreck(s) {
  for (const part of Object.keys(s.ship.parts)) damage(s.ship.parts, { part, speed: 1000 });
}

// Steps a wreck until the tick after its recovery, walking the state and
// round-tripping the founder record through JSON on every tick, the trim and
// reef keys pressed throughout; `before` runs ahead of each step. Returns the
// ticks the ship stayed foundered. The tick after the recovery takes one NaN
// and one infinite trim step.
function fallAndRecover(s, label, before = () => {}) {
  const limit = Math.round(FOUNDER_DELAY / DT) + 2;
  let fell = 0;
  for (let tick = 1; tick <= limit; tick++) {
    trimSail(s, TRIM_STEPS[tick % TRIM_STEPS.length]);
    if (tick % 7 === 0) reefSail(s);
    before(tick);
    const was = s.ship.foundered;
    step(s, { thrust: 1, lift: 1, steer: 1 });
    assertPlainState(s, `${label}, tick ${tick}`);
    const { foundered } = s.ship;
    if (foundered) {
      fell++;
      assert.deepStrictEqual(
        JSON.parse(JSON.stringify(foundered)),
        foundered,
        `${label}, tick ${tick}`,
      );
    } else if (was) {
      assert.equal(s.ship.recoveredAt, s.time, `${label}: recovered on tick ${tick}`);
      const trim = s.ship.sailTrim;
      trimSail(s, Number.NaN);
      trimSail(s, Number.POSITIVE_INFINITY);
      assert.equal(s.ship.sailTrim, trim, `${label}: the sound ship ignored the non-finite steps`);
      step(s);
      assertPlainState(s, `${label}, the tick after recovery`);
      return fell;
    }
  }
  assert.fail(`${label}: not recovered after ${limit} ticks`);
}

test("a founder mid-fall and its recovery are plain data on every tick", () => {
  // Underway on the skiff with debris in flight, the pilot put off the helm.
  const a = createState();
  install(a, example(false), true);
  assert.equal(moor(a), true, "fixture: moored at the home dock");
  unmoor(a);
  toggleHelm(a);
  for (let tick = 0; tick < 150; tick++) step(a, { thrust: 1, lift: 1 });
  wreck(a);
  step(a);
  assert.ok(a.ship.foundered, "fixture: the skiff founders underway");
  assert.ok(a.ship.debris.length > 0, "fixture: debris in flight as it falls");
  assertPlainState(a, "underway, the founder tick");
  const fellA = fallAndRecover(a, "underway");
  assert.ok(fellA > 1, `fixture: fell for ${fellA} ticks`);
  assert.ok(a.ship.moored, "fixture: recovered moored");

  // On the lookout's ladder late in the fall: the climb holds a part record up
  // to the recovery tick, which ends it.
  const b = createState();
  install(b, lookout(), true);
  b.player.pos.set(2, 0, 1); // at the foot of the lookout's ladder
  damage(b.ship.parts, { part: "hull", speed: 1000 }); // only the root, so the ladder stays fitted
  step(b);
  assert.ok(b.ship.foundered, "fixture: the lookout founders");
  assertPlainState(b, "ladder, the founder tick");
  let climbing = false;
  const fellB = fallAndRecover(b, "ladder", (tick) => {
    if (tick === GRAB_TICK) climbLadder(b);
    climbing = b.player.climb !== null;
  });
  assert.ok(fellB > GRAB_TICK, `fixture: fell for ${fellB} ticks`);
  assert.ok(climbing, "fixture: on the ladder when the ship was recovered");
  assert.equal(b.player.climb, null, "the recovery ended the climb");
});
