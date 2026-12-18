import assert from "node:assert/strict";
import test from "node:test";
import { FOUNDER_DELAY } from "../src/founder.js";
import { damage, starter } from "../src/parts.js";
import * as sim from "../src/sim.js";

const { createState, install, moor, step, toggleHelm, unmoor } = sim;

// A foundered ship answers no control, the sail's trim and reef included. The
// wind still pushes the wreck sideways, the same way whatever they were set to.
const SETTINGS = [
  { sailTrim: -1, reef: 1 },
  { sailTrim: 0, reef: 1 },
  { sailTrim: 1, reef: 1 },
  { sailTrim: 0, reef: 0.2 }, // storm reef
];
const TICKS = 120;
const DELAY_TICKS = Math.round(FOUNDER_DELAY / sim.DT);

// Cast off and climb away over open air, then turn the sail to `settings` in a
// steady crosswind; with `founder`, take the root to 0 first.
function ship(settings, founder) {
  const s = createState();
  install(s, starter(), true);
  moor(s);
  unmoor(s);
  toggleHelm(s);
  for (let i = 0; i < 150; i++) step(s, { thrust: 1, lift: 1 });
  s.ship.wind.set(0, 0, 8);
  if (founder) {
    damage(s.ship.parts, { part: "hull", speed: 40 });
    step(s);
    assert.ok(s.ship.foundered);
  }
  Object.assign(s.ship, settings);
  return s;
}

const motion = (s) => [...s.ship.pos.toArray(), ...s.ship.vel.toArray()];

test("trim and reef do not change how a foundered ship moves", () => {
  const ships = SETTINGS.map((settings) => ship(settings, true));
  for (let t = 1; t <= TICKS; t++) {
    for (const s of ships) step(s);
    assert.ok(ships[0].ship.foundered, `tick ${t}: still foundered`);
    const want = motion(ships[0]);
    for (const [i, s] of ships.entries())
      for (const [k, v] of motion(s).entries())
        assert.ok(Object.is(v, want[k]), `tick ${t}, ${JSON.stringify(SETTINGS[i])}: ${k}`);
  }
  // Without wind the wreck stays at z 0; at neutral sail this wind carries it about 0.2 m.
  assert.ok(ships[0].ship.pos.z > 0.1, "the crosswind still pushes the wreck downwind");
});

// The test above compares foundered ships with each other, which holds for any
// neutral sail. This one pins the neutral sail itself at trim 0: in a wind dead
// along the heading a sail at trim 0 makes no lift, so the wreck moves exactly
// as one in still air, whatever trim and reef are stored. At any other trim the
// sail would make lift and push it sideways.
test("a foundered ship's sail sits at trim 0 whatever is stored", () => {
  const wreck = (wind, settings) => {
    const s = ship(settings, true);
    s.ship.wind.set(...wind);
    s.ship.yaw = 0;
    s.ship.vel.x = 0;
    s.ship.vel.z = 0;
    return s;
  };
  const calm = wreck([0, 0, 0], {});
  const ships = [
    wreck([8, 0, 0], { sailTrim: 1, reef: 1 }),
    wreck([8, 0, 0], { sailTrim: 0, reef: 1 }),
    wreck([8, 0, 0], { sailTrim: -1, reef: 0.2 }),
  ];
  for (let t = 1; t <= TICKS; t++) {
    step(calm);
    for (const s of ships) step(s);
    assert.ok(calm.ship.foundered, `tick ${t}: still foundered`);
    const want = motion(calm);
    for (const [i, s] of ships.entries())
      for (const [k, v] of motion(s).entries())
        assert.ok(Object.is(v, want[k]), `tick ${t}, ship ${i}: ${k} ${v} vs ${want[k]}`);
  }
});

test("the same settings do change how a ship that never founders moves", () => {
  const ships = SETTINGS.map((settings) => ship(settings, false));
  for (let t = 1; t <= TICKS; t++) for (const s of ships) step(s);
  const seen = new Set(ships.map((s) => JSON.stringify(motion(s))));
  assert.equal(seen.size, SETTINGS.length, "every setting moves the ship differently");
});

test("the trim and reef keys keep their steps and limits", () => {
  const s = createState();
  s.ship.sailTrim = 0.95;
  sim.trimSail(s, 0.1);
  assert.equal(s.ship.sailTrim, 1);
  s.ship.sailTrim = -0.95;
  sim.trimSail(s, -0.1);
  assert.equal(s.ship.sailTrim, -1);
  s.ship.sailTrim = 0.3;
  sim.trimSail(s, -0.1);
  assert.equal(s.ship.sailTrim, 0.3 - 0.1);
  const reefs = [];
  for (let i = 0; i < 4; i++) {
    sim.reefSail(s);
    reefs.push(s.ship.reef);
  }
  assert.deepEqual(reefs, [0.5, 0.2, 1, 0.5]);
});

// A trim step arrives from input code; one that is not a finite number is
// ignored, so it can neither store a NaN nor, as the string "0.1" would by
// concatenation, move the sheet.
test("the trim key ignores a step that is not a finite number", () => {
  for (const bad of [Number.NaN, undefined, "0.1", {}, null, true, Number.POSITIVE_INFINITY]) {
    const s = createState();
    s.ship.sailTrim = 0.3;
    const before = JSON.stringify(s);
    sim.trimSail(s, bad);
    assert.equal(JSON.stringify(s), before, `${typeof bad} ${String(bad)}`);
    assert.ok(Object.is(s.ship.sailTrim, 0.3), `${typeof bad} ${String(bad)}`);
  }
});

// A NaN trim that a restored state carries stays NaN under the trim key, and
// the sail fails closed as before: the ship moves exactly as one with the sail
// furled and sheeted to the hull.
test("a stored NaN trim is not made worse and the sail stays furled", () => {
  const s = createState();
  s.ship.sailTrim = Number.NaN;
  for (const delta of [0.1, -0.1, Number.NaN]) {
    sim.trimSail(s, delta);
    assert.ok(Object.is(s.ship.sailTrim, Number.NaN), `after a step of ${delta}`);
  }
  const ships = [ship({ sailTrim: Number.NaN }, false), ship({ sailTrim: 0, reef: 0 }, false)];
  for (let t = 1; t <= TICKS; t++) {
    for (const each of ships) step(each);
    const want = motion(ships[1]);
    for (const [k, v] of motion(ships[0]).entries())
      assert.ok(Object.is(v, want[k]), `tick ${t}: ${k}`);
  }
});

// Keys pressed during the fall change nothing, so after the recovery the sail
// is set as it was before the founder.
test("trim and reef keys do nothing while foundered", () => {
  const s = ship({ sailTrim: 0.3, reef: 0.5 }, true);
  let ticks = 0;
  while (s.ship.foundered) {
    assert.ok(++ticks <= DELAY_TICKS, `still foundered after ${ticks} ticks`);
    sim.trimSail(s, 0.1);
    sim.trimSail(s, -0.1);
    sim.trimSail(s, 0.1);
    sim.reefSail(s);
    assert.equal(s.ship.sailTrim, 0.3);
    assert.equal(s.ship.reef, 0.5);
    step(s);
  }
  assert.ok(s.ship.moored, "recovered");
  assert.equal(s.ship.sailTrim, 0.3);
  assert.equal(s.ship.reef, 0.5);
});
