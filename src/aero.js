// Sail aerodynamics. Pure functions, no browser, no three.js, no wall clock,
// so the whole thing runs under `node --test`. Everything is 2D in the
// horizontal plane with plain {x, z} vectors in metres and m/s; the caller
// measures the geometry each frame and hands this module plain numbers.
//
// shortcut: forces not yet applied in src/sim.js and no windsock/telltale in
// src/game.js or src/wind.js; wiring is a follow-up once those unlock.

// A steady breeze blowing toward +x. Constant, so trials are repeatable.
export const WIND = { x: 6, z: 0 };

// Air density at low altitude (kg/m^3) and default peak sail coefficients.
export const RHO = 1.225;
export const CL_MAX = 1.4;
export const CD_MAX = 1.2;

// Air velocity seen at the sail mount: the wind minus the mount's own motion.
export function apparentWind(wind, sailVelocity) {
  return { x: wind.x - sailVelocity.x, z: wind.z - sailVelocity.z };
}

// Magnitude of an {x, z} vector.
export function apparentSpeed(apparent) {
  return Math.hypot(apparent.x, apparent.z);
}

// Wrap an angle into (-PI, PI].
function wrap(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

// Angle between the apparent-wind direction and the sail chord (the heading),
// in radians, normalized to [-PI, PI]. Zero when the wind runs along the
// heading, +/-PI/2 across it; the sign follows the +z (starboard) side.
export function angleOfAttack(apparent, headingRadians) {
  return wrap(Math.atan2(apparent.z, apparent.x) - headingRadians);
}

// Lift force magnitude. The coefficient follows sin(2*aoa): zero when the wind
// is along the chord (0) or square to it (PI/2), peaking near PI/4. The sign of
// the angle carries through so a later slice knows which way the lift points.
export function sailLift(apparentSpeedValue, aoaRadians, area, coeffMax = CL_MAX) {
  const q = 0.5 * RHO * area * apparentSpeedValue * apparentSpeedValue;
  return q * coeffMax * Math.sin(2 * aoaRadians);
}

// Drag force magnitude. The coefficient follows sin^2(aoa) (equivalently
// (1 - cos(2*aoa))/2): zero along the chord, rising monotonically with |aoa| to
// coeffMax when the sail is square to the wind.
export function sailDrag(apparentSpeedValue, aoaRadians, area, coeffMax = CD_MAX) {
  const q = 0.5 * RHO * area * apparentSpeedValue * apparentSpeedValue;
  const s = Math.sin(aoaRadians);
  return q * coeffMax * s * s;
}
