import assert from "node:assert/strict";
import test from "node:test";
import {
  compareSailPlacements,
  leeway,
  placementMetrics,
  speedMadeGood,
} from "../src/sail-trials.js";

// Round 7: sail-trial readouts (roadmap sec 4 'Show leeway and speed toward a
// selected buoy', 'Compare two sail placements in identical wind'). Pure,
// deterministic math over plain {x, z} vectors; float asserts are approximate.

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} !~= ${b}`);

test("leeway is zero when velocity runs along the heading", () => {
  // Bow and travel both along +x.
  near(leeway(0, { x: 5, z: 0 }), 0);
  // An arbitrary heading, with velocity built along it.
  const h = 0.7;
  near(leeway(h, { x: 5 * Math.cos(h), z: 5 * Math.sin(h) }), 0);
  // A still craft has no travel direction, so no drift.
  assert.equal(leeway(1.2, { x: 0, z: 0 }), 0);
});

test("leeway is signed by the side the craft slides to", () => {
  // Heading along +x, drifting to +z (starboard) -> positive, square across.
  near(leeway(0, { x: 0, z: 5 }), Math.PI / 2);
  // Drifting to -z (port) -> negative.
  near(leeway(0, { x: 0, z: -5 }), -Math.PI / 2);
  // A small slip to starboard of the heading is a small positive angle.
  assert.ok(leeway(0, { x: 10, z: 1 }) > 0);
  assert.ok(leeway(0, { x: 10, z: -1 }) < 0);
});

test("speed made good is positive toward the buoy, negative away, zero abeam", () => {
  const from = { x: 0, z: 0 };
  const buoy = { x: 10, z: 0 };
  near(speedMadeGood({ x: 3, z: 0 }, from, buoy), 3); // straight at it
  near(speedMadeGood({ x: -3, z: 0 }, from, buoy), -3); // straight away
  near(speedMadeGood({ x: 0, z: 4 }, from, buoy), 0); // square across the bearing
});

test("speed made good projects onto an off-axis bearing", () => {
  // Buoy due +z of the start; velocity of 2 m/s along +z closes at 2 m/s.
  near(speedMadeGood({ x: 0, z: 2 }, { x: 0, z: 0 }, { x: 0, z: 10 }), 2);
  // A 3-4-5 bearing: velocity (3,4) onto unit (0.6,0.8) is the full 5 m/s.
  near(speedMadeGood({ x: 3, z: 4 }, { x: 0, z: 0 }, { x: 3, z: 4 }), 5);
  // Degenerate bearing (already at the buoy) yields 0, never NaN.
  assert.equal(speedMadeGood({ x: 3, z: 4 }, { x: 2, z: 2 }, { x: 2, z: 2 }), 0);
});

test("compareSailPlacements ranks two placements in identical wind", () => {
  const wind = { x: 6, z: 0 };
  // Both sails square to the breeze (heading 0, dead-downwind), differing only
  // in area: the bigger sail must drive harder, with no lateral force.
  const big = { heading: 0, area: 20 };
  const small = { heading: 0, area: 10 };
  const result = compareSailPlacements(wind, big, small);
  assert.ok(result.a.drive > 0);
  assert.ok(result.a.drive > result.b.drive);
  assert.ok(result.driveDifference > 0);
  assert.equal(result.better, "a");
  near(result.a.lateral, 0);
  near(result.b.lateral, 0);
  // Area is linear in the force, so twice the area is twice the drive.
  near(result.a.drive, 2 * result.b.drive);
});

test("compareSailPlacements is deterministic and orders the weaker sail second", () => {
  const wind = { x: 6, z: 0 };
  const a = { heading: 0, area: 10 };
  const b = { heading: 0, area: 25 };
  const first = compareSailPlacements(wind, a, b);
  const second = compareSailPlacements(wind, a, b);
  assert.deepEqual(first, second); // identical inputs -> identical output
  assert.equal(first.better, "b"); // the larger sail wins
  assert.ok(first.driveDifference < 0);
});

test("compareSailPlacements reports a tie for identical placements", () => {
  const wind = { x: 6, z: 2 };
  const p = { heading: 0.4, area: 15, velocity: { x: 1, z: 0 } };
  const result = compareSailPlacements(wind, p, { ...p });
  assert.equal(result.better, "tie");
  near(result.driveDifference, 0);
});

test("placementMetrics returns a zeroed force when there is no apparent wind", () => {
  // Sail mount moving exactly with the wind: nothing flows over the sail.
  const metrics = placementMetrics(
    { x: 6, z: 0 },
    { heading: 0, area: 12, velocity: { x: 6, z: 0 } },
  );
  assert.equal(metrics.speed, 0);
  assert.equal(metrics.drive, 0);
  assert.equal(metrics.lateral, 0);
  assert.deepEqual(metrics.force, { x: 0, z: 0 });
});
