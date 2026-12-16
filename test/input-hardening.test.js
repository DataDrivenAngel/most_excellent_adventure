import assert from "node:assert/strict";
import test from "node:test";
import { createState, step, toggleHelm } from "../src/sim.js";

// Single-player robustness: inputs and sail controls that used to throw inside
// the tick or push NaN into the ship's pose.

const pose = (s) => [
  ...s.ship.pos.toArray(),
  ...s.ship.vel.toArray(),
  s.ship.yaw,
  s.ship.bank,
  ...s.player.pos.toArray(),
  ...s.player.vel.toArray(),
];

// Step two sessions side by side and require identical poses every tick.
function assertSame(setupA, setupB, input, ticks) {
  const a = setupA();
  const b = setupB();
  for (let t = 0; t < ticks; t++) {
    step(a, input(t));
    step(b, input(t));
    assert.deepEqual(pose(b), pose(a), `diverged at tick ${t + 1}`);
  }
  return b;
}

test("a null or non-object command is neutral and never throws", () => {
  for (const input of [null, 5, "w", true, []]) {
    const neutral = createState();
    const s = createState();
    for (let t = 0; t < 30; t++) {
      step(neutral, {});
      step(s, input);
    }
    assert.deepEqual(pose(s), pose(neutral), JSON.stringify(input));
  }
});

// The starter at the helm in a quartering breeze, with the given sail controls.
const sailing = (reef, trim) => () => {
  const s = createState();
  s.ship.wind.set(-4.2, 0, 4.2);
  s.ship.reef = reef;
  s.ship.sailTrim = trim;
  toggleHelm(s);
  return s;
};
const helm = () => ({ thrust: 0.3, steer: 0.2 });

test("a non-finite sail control fails closed: furled and sheeted to the hull", () => {
  for (const bad of [Number.NaN, Infinity, -Infinity, "0.5"]) {
    for (const [reef, trim] of [
      [bad, 0.4],
      [1, bad],
      [bad, bad],
    ]) {
      const s = assertSame(sailing(0, 0), sailing(reef, trim), helm, 120);
      assert.ok(pose(s).every(Number.isFinite), `reef ${reef}, trim ${trim}`);
    }
  }
});

test("finite sail controls clamp to their ranges", () => {
  assertSame(sailing(1, 0.3), sailing(5, 0.3), helm, 120);
  assertSame(sailing(0, 0.3), sailing(-2, 0.3), helm, 120);
  assertSame(sailing(1, Math.PI / 2), sailing(1, 9), helm, 120);
  assertSame(sailing(1, -Math.PI / 2), sailing(1, -9), helm, 120);
});

test("missing sail controls keep their defaults: full sail, sheeted to the hull", () => {
  assertSame(sailing(1, 0), sailing(undefined, undefined), helm, 120);
});
