/** @typedef {{x: number, z: number}} XZ */

// Sail aerodynamics. Pure functions, no browser, no three.js, no wall clock,
// so the whole thing runs under `node --test`. Everything is 2D in the
// horizontal plane with plain {x, z} vectors in metres and m/s; the caller
// measures the geometry each frame and hands this module plain numbers.
//
// src/sim.js applies the sail force from apparentWind at the hull's centre; the
// windsock (src/windsock.js) reads apparentWindAt at its mount.

// A steady breeze blowing toward +x. Constant, so trials are repeatable.
export const WIND = { x: 6, z: 0 };

// Air density at low altitude (kg/m^3) and default peak sail coefficients.
export const RHO = 1.225;
export const CL_MAX = 1.4;
export const CD_MAX = 1.2;

// Air velocity seen at the sail mount: the wind minus the mount's own motion.
/**
 * @param {XZ} wind
 * @param {XZ} sailVelocity
 */
export function apparentWind(wind, sailVelocity) {
  return { x: wind.x - sailVelocity.x, z: wind.z - sailVelocity.z };
}

// True for an {x, z} object whose fields are both finite numbers.
/**
 * @param {XZ} v
 */
function finiteXZ(v) {
  return Number.isFinite(v?.x) && Number.isFinite(v?.z);
}

// Air velocity at a mount on a turning ship: the wind minus the mount's own
// horizontal velocity. The mount moves with the hull's `velocity` plus the
// turn rate (rad/s about +Y, the sim's ship.turn) crossed with its world-frame
// `offset` from the ship's origin, which adds turn * (offset.z, -offset.x).
// Any non-finite input gives zero wind, so a corrupt state never yields NaN.
/**
 * @param {XZ} wind
 * @param {XZ} velocity
 * @param {number} turn
 * @param {XZ} offset
 */
export function apparentWindAt(wind, velocity, turn, offset) {
  if (!finiteXZ(wind) || !finiteXZ(velocity) || !Number.isFinite(turn) || !finiteXZ(offset))
    return { x: 0, z: 0 };
  const x = wind.x - velocity.x - turn * offset.z;
  const z = wind.z - velocity.z + turn * offset.x;
  return Number.isFinite(x) && Number.isFinite(z) ? { x, z } : { x: 0, z: 0 };
}

// Magnitude of an {x, z} vector.
/**
 * @param {XZ} apparent
 */
export function apparentSpeed(apparent) {
  return Math.hypot(apparent.x, apparent.z);
}

// Wrap an angle into (-PI, PI].
/**
 * @param {number} angle
 */
function wrap(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

// Angle between the apparent-wind direction and the sail chord (the heading),
// in radians, normalized to [-PI, PI]. Zero when the wind runs along the
// heading, +/-PI/2 across it; the sign follows the +z (starboard) side.
/**
 * @param {XZ} apparent
 * @param {number} headingRadians
 */
export function angleOfAttack(apparent, headingRadians) {
  return wrap(Math.atan2(apparent.z, apparent.x) - headingRadians);
}

// Lift force magnitude. The coefficient follows sin(2*aoa): zero when the wind
// is along the chord (0) or square to it (PI/2), peaking near PI/4. The sign of
// the angle carries through so a later slice knows which way the lift points.
/**
 * @param {number} apparentSpeedValue
 * @param {number} aoaRadians
 * @param {number} area
 * @param {number} coeffMax
 */
export function sailLift(apparentSpeedValue, aoaRadians, area, coeffMax = CL_MAX) {
  const q = 0.5 * RHO * area * apparentSpeedValue * apparentSpeedValue;
  return q * coeffMax * Math.sin(2 * aoaRadians);
}

// Drag force magnitude, acting downwind. A running sail is drag-driven, so the
// coefficient follows (1 + cos aoa)/2: greatest dead-downwind (aoa 0, the sail
// eased square to the breeze), falling to zero head-to-wind (aoa +/-PI, the sail
// flagging). It is even in aoa, so the side the wind blows from does not change
// the magnitude. This replaces the earlier sin^2(aoa) curve, which modelled a
// fixed fore-and-aft sail and wrongly gave zero drag dead-downwind.
/**
 * @param {number} apparentSpeedValue
 * @param {number} aoaRadians
 * @param {number} area
 * @param {number} coeffMax
 */
export function sailDrag(apparentSpeedValue, aoaRadians, area, coeffMax = CD_MAX) {
  const q = 0.5 * RHO * area * apparentSpeedValue * apparentSpeedValue;
  return (q * coeffMax * (1 + Math.cos(aoaRadians))) / 2;
}
