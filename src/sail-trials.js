// Sail-trial math for skyships: leeway, speed made good toward a buoy, and a
// head-to-head of two sail placements in one wind. Pure, deterministic,
// input-driven ES-module functions - no sim, no game, no DOM, no wall clock -
// so the whole thing runs under `node --test`. Everything is 2D in the
// horizontal plane with plain {x, z} vectors in metres and m/s, matching
// src/aero.js's atan2(z, x) angle convention: 0 rad points along +x, +PI/2
// along +z (starboard).
//
// shortcut: compareSailPlacements scores the raw aero sail force (drive along
// the sail chord), leaving out the hull's keel/leeway factor and mass that
// src/sim.js applies - it ranks sails, not the hull's resulting acceleration.
// Refine when a trial needs the full hull response.

import { angleOfAttack, apparentSpeed, apparentWind, sailDrag, sailLift } from "./aero.js";

// Wrap an angle into (-PI, PI].
function wrap(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

// Drift angle (radians) between the heading and the horizontal velocity
// direction, normalized to [-PI, PI]. Zero when the craft tracks straight along
// its heading; the sign follows the +z (starboard) side, so a positive leeway
// means the craft is sliding to starboard of where its bow points. A still
// craft has no travel direction, so this returns 0.
export function leeway(headingRad, velocity) {
  const speed = Math.hypot(velocity.x, velocity.z);
  if (speed < 1e-9) return 0;
  return wrap(Math.atan2(velocity.z, velocity.x) - headingRad);
}

// Speed made good toward a buoy (m/s): the horizontal velocity projected onto
// the unit bearing from `from` to `buoy`. Positive closes on the buoy, negative
// opens from it, zero runs square to it. A degenerate bearing (already at the
// buoy) yields 0.
export function speedMadeGood(velocity, from, buoy) {
  const bx = buoy.x - from.x;
  const bz = buoy.z - from.z;
  const bearing = Math.hypot(bx, bz);
  if (bearing < 1e-9) return 0;
  return (velocity.x * bx + velocity.z * bz) / bearing;
}

// Raw aero force and its breakdown for one sail placement under a given wind.
// A placement is { heading, area, velocity }: the sail chord direction in
// radians (atan2(z, x) frame), the working sail area in m^2, and the sail
// mount's own {x, z} velocity (defaults to still). Returns the apparent speed,
// angle of attack, lift and drag magnitudes, the combined force vector, and
// that force resolved into drive (along the heading) and lateral (to the
// heading's +z/starboard side). Mirrors the force shape in src/sim.js's
// sail-force block.
export function placementMetrics(wind, placement) {
  const { heading, area } = placement;
  const velocity = placement.velocity ?? { x: 0, z: 0 };
  const apparent = apparentWind(wind, velocity);
  const speed = apparentSpeed(apparent);
  if (speed < 1e-9) {
    return { speed: 0, aoa: 0, lift: 0, drag: 0, force: { x: 0, z: 0 }, drive: 0, lateral: 0 };
  }
  const aoa = angleOfAttack(apparent, heading);
  const lift = sailLift(speed, aoa, area);
  const drag = sailDrag(speed, aoa, area);
  // Drag acts downwind (along the apparent-wind unit); lift 90 degrees from it.
  const dirx = apparent.x / speed;
  const dirz = apparent.z / speed;
  const fx = drag * dirx - lift * dirz;
  const fz = drag * dirz + lift * dirx;
  // Resolve onto the heading: drive along the chord, lateral to its +z side.
  const hx = Math.cos(heading);
  const hz = Math.sin(heading);
  const drive = fx * hx + fz * hz;
  const lateral = fx * -hz + fz * hx;
  return { speed, aoa, lift, drag, force: { x: fx, z: fz }, drive, lateral };
}

// Compare two sail placements in the SAME wind. Returns each placement's full
// metrics, the drive difference (a minus b), and which placement drives harder
// ("a", "b", or "tie" within a small tolerance). Deterministic: identical
// inputs give identical output, so a trial can rank placements repeatably.
export function compareSailPlacements(wind, placementA, placementB) {
  const a = placementMetrics(wind, placementA);
  const b = placementMetrics(wind, placementB);
  const driveDifference = a.drive - b.drive;
  let better = "tie";
  if (Math.abs(driveDifference) > 1e-9) better = driveDifference > 0 ? "a" : "b";
  return { a, b, driveDifference, better };
}
