// Lift-capacity math for skyships. Pure functions, no browser, no three.js,
// no wall clock, so the whole thing runs under `node --test`. The caller hands
// this module plain numbers and part records; it returns forces in newtons.
//
// shortcut: lift part not yet in hull.js catalog or builder display; sim/builder
// wiring is a follow-up once src/sim.js and src/game.js unlock.

import { healthOf } from "./hull.js";

// Lift-module type -> maximum upward force in newtons at full health.
// These are the planned lift pods; a later slice adds them to the hull catalog.
export const LIFT = {
  lift: 14000,
  liftLight: 8000,
};

// Total upward force a set of lift modules can produce, in newtons.
// `modules` is an array of { type, health }; health is a percentage in [0, 100].
// A module at half health lifts half its rated force. Bad records are handled
// without throwing: an unrecognised type, or health that is not a finite number,
// contributes nothing. Finite health is clamped to [0, 100], so a bad record can
// neither inflate capacity nor turn the total into NaN. `Object.hasOwn` keeps
// inherited keys like "toString" or "constructor" from matching a rated type.
export function liftCapacity(modules) {
  let total = 0;
  for (const m of modules) {
    if (!Object.hasOwn(LIFT, m.type)) continue;
    const rated = LIFT[m.type];
    const health = Math.max(0, Math.min(100, healthOf(m)));
    total += (rated * health) / 100;
  }
  return total;
}

// Downward force of a mass under gravity, in newtons. `g` defaults to Earth's
// 9.81 m/s^2; the sim can pass its own constant to stay in step with it.
export function loadWeight(massKg, g = 9.81) {
  return massKg * g;
}

// Spare upward force once the load is held, in newtons. Negative means the lift
// modules cannot hold the weight and the craft descends.
export function remainingLift(capacityN, weightN) {
  return capacityN - weightN;
}

// True when the lift modules can hold the load, i.e. capacity meets or exceeds
// weight. The over-limit gate a launch check uses.
export function withinLiftLimit(capacityN, weightN) {
  return capacityN >= weightN;
}
