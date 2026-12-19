import assert from "node:assert/strict";
import test from "node:test";
import { cell, example, piece } from "../src/hull.js";
import { createState, DT, install, step, toggleHelm } from "../src/sim.js";
import { cellIslands, FOOTPRINT } from "../src/worldgen.js";

// The flight figures that plans/world-generation.md quotes for route planning
// and the deck band, measured on the real sim. Every run starts far from all
// islands, so no contact bends the path. A flight-model change that moves a
// figure fails here; update the note with the new number. Tolerances: times
// to the tick, distances 0.05 m, hover limits 0.001 m, shares 0.05 points.

const FAR = 5000;
const TICKS_PER_SECOND = Math.round(1 / DT);

// The ship's horizontal distance from where it started.
function travelled(s, from) {
  return Math.hypot(s.ship.pos.x - from.x, s.ship.pos.z - from.z);
}

// A ship at FAR, FAR with the helm taken.
function launch(parts) {
  const s = createState();
  if (parts) install(s, parts, true);
  toggleHelm(s);
  s.ship.pos.set(FAR, 0, FAR);
  return s;
}

// The example hull with energy parts added, flown at full thrust in still air
// for 120 s. `hold` steers against yaw, as a player would, to fly straight.
function fuelRun(extra, hold) {
  const parts = example(false);
  for (const [type, x, z] of extra) parts[cell(x, z)] = piece(type, x, z);
  const s = launch(parts);
  const from = { x: s.ship.pos.x, z: s.ship.pos.z };
  let death = null;
  let maxYaw = 0;
  for (let tick = 1; tick <= 120 * TICKS_PER_SECOND; tick++) {
    const steer = hold ? Math.max(-1, Math.min(1, 4 * s.ship.yaw + 2 * s.ship.turn)) : 0;
    step(s, { thrust: 1, steer });
    maxYaw = Math.max(maxYaw, Math.abs(s.ship.yaw));
    if (!death && s.ship.power === 0 && s.ship.fuel === 0)
      death = { tick, distance: travelled(s, from) };
  }
  return {
    death,
    coast: travelled(s, from),
    maxYaw,
    speed: Math.hypot(s.ship.vel.x, s.ship.vel.z),
  };
}

const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual}, quoted ${expected}`);

test("one power store, generator and fuel tank: engines die at 6.77 s after 41.7 m", () => {
  // Three different single parts cannot sit symmetrically off the keel, so
  // the build pulls to one side and the run steers straight.
  const run = fuelRun(
    [
      ["power", 0, 2],
      ["generator", 1, 2],
      ["fuel", 2, 2],
    ],
    true,
  );
  assert.ok(run.maxYaw < 0.05, `yaw ${run.maxYaw}`);
  assert.equal(run.death.tick, 406);
  near(run.death.tick * DT, 6.77, 0.005, "seconds until the engines die");
  near(run.death.distance, 41.67, 0.05, "distance when the engines die");
  near(run.coast, 52.84, 0.05, "distance with the coast");
  assert.ok(run.speed < 1e-6);
});

test("two of each, mirrored: engines die at 12.35 s after 71.9 m", () => {
  const run = fuelRun(
    [
      ["power", 0, 2],
      ["generator", 1, 2],
      ["fuel", 2, 2],
      ["power", 0, -2],
      ["generator", 1, -2],
      ["fuel", 2, -2],
    ],
    false,
  );
  assert.equal(run.maxYaw, 0);
  assert.equal(run.death.tick, 741);
  near(run.death.tick * DT, 12.35, 0.005, "seconds until the engines die");
  near(run.death.distance, 71.86, 0.05, "distance when the engines die");
  near(run.coast, 81.13, 0.05, "distance with the coast");
  assert.ok(run.speed < 1e-6);
});

test("the starter ship cruises at 11 m/s without fuel and coasts 18.8 m to a stop", () => {
  const s = launch();
  for (let i = 0; i < 60 * TICKS_PER_SECOND; i++) step(s, { thrust: 1 });
  const cruise = Math.hypot(s.ship.vel.x, s.ship.vel.z);
  const from = { x: s.ship.pos.x, z: s.ship.pos.z };
  for (let i = 0; i < 60 * TICKS_PER_SECOND; i++) step(s, {});
  assert.equal(s.ship.maxPower, 0); // no power store, so nothing runs dry
  near(cruise, 10.98, 0.005, "cruise speed");
  near(travelled(s, from), 18.8, 0.05, "coast to a stop");
  assert.ok(Math.hypot(s.ship.vel.x, s.ship.vel.z) < 1e-6);
});

test("over 1,000 s the hover bob keeps the deck within the quoted limits", () => {
  for (const lift of [1, -1]) {
    const s = launch();
    for (let i = 0; i < 600; i++) step(s, { lift });
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    let window20 = null;
    for (let i = 0; i < 1000 * TICKS_PER_SECOND; i++) {
      step(s, { lift });
      low = Math.min(low, s.ship.pos.y);
      high = Math.max(high, s.ship.pos.y);
      if (i === 20 * TICKS_PER_SECOND - 1) window20 = [low, high];
    }
    const [quotedLow, quotedHigh, low20, high20] =
      lift > 0 ? [11.5196, 12.4793, 11.5357, 12.4754] : [-12.4804, -11.5207, -12.4643, -11.5246];
    near(low, quotedLow, 0.001, `lift ${lift} lowest`);
    near(high, quotedHigh, 0.001, `lift ${lift} highest`);
    // The first 20 s alone give a narrower range: the bob takes longer to
    // reach its extremes.
    near(window20[0], low20, 0.001, `lift ${lift} lowest in 20 s`);
    near(window20[1], high20, 0.001, `lift ${lift} highest in 20 s`);
    // So the deck can be held level with any height in [-11.5, 11.5].
    assert.ok(lift > 0 ? low > 11.5 : high < -11.5);
  }
});

// Rim-to-rim gap from each generated island to its nearest generated
// neighbour within two cells, over 5 seeds and 120 by 120 cells each.
function nearestGaps() {
  const gaps = [];
  for (const seed of [1, 7, 12345, 4000000000, 99]) {
    const grid = new Map();
    for (let cz = -60; cz < 60; cz++)
      for (let cx = -60; cx < 60; cx++)
        for (const island of cellIslands(seed, cx, cz))
          if (!island.authored) grid.set(`${cx},${cz}`, island);
    for (const [key, a] of grid) {
      const [cx, cz] = key.split(",").map(Number);
      let best = Number.POSITIVE_INFINITY;
      for (let dz = -2; dz <= 2; dz++)
        for (let dx = -2; dx <= 2; dx++) {
          const b = (dx || dz) && grid.get(`${cx + dx},${cz + dz}`);
          if (b) best = Math.min(best, Math.hypot(a.x - b.x, a.z - b.z) - FOOTPRINT * (a.r + b.r));
        }
      if (best < Number.POSITIVE_INFINITY) gaps.push(best);
    }
  }
  return gaps.sort((a, b) => a - b);
}

test("nearest gaps and the share each fuel build can cross", () => {
  const gaps = nearestGaps();
  const at = (p) => gaps[Math.floor(p * (gaps.length - 1))];
  const share = (f) => gaps.filter(f).length / gaps.length;
  assert.equal(gaps.length, 54140);
  near(at(0), 17.28, 0.05, "smallest gap");
  near(at(0.5), 50.73, 0.05, "median gap");
  near(at(0.9), 72.94, 0.05, "90th percentile gap");
  near(at(1), 151.27, 0.05, "largest gap");
  // Route planning uses the distance at which the engines die, not the coast.
  near(
    share((g) => g <= 41.7),
    0.2797,
    0.0005,
    "one of each",
  );
  near(
    share((g) => g > 41.7 && g <= 71.9),
    0.6095,
    0.0005,
    "two of each",
  );
  near(
    share((g) => g > 71.9),
    0.1108,
    0.0005,
    "more fuel or the wind",
  );
});
