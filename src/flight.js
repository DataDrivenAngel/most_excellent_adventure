// Analytic ship flight for one fixed tick. No renderer, wall clock, player or
// seat state: the caller passes a ship and one already-authorized helm command.
//
// Forces enter through named terms. Each term returns a ship-local force in
// newtons and a torque in newton-metres (+X bow, +Y up, +Z starboard), or null
// when it contributes nothing; sumTerms() adds a set of terms. The target is one
// summed force per tick. Today the model applies them in its existing order,
// which this module keeps exactly:
//   1. preDragForce   powered thrust
//   2. yaw and bank   the handling controllers
//   3. drag           horizontal hull drag
//   4. postDragForce  sail, using the post-drag velocity for apparent wind, then
//                     fin damping of sideways drift
//   5. liftControl    lift pods steer the hover target; a controller, not a force
//   6. hover and position integration
// Moving sail force before drag, to reach the single summed seam, is a separate
// measured behavior change. Torque is summed with each force but not applied
// until every hull has inertia. A Rapier integrator would later replace
// applyForce().

import { Vector3 } from "../vendor/three.core.min.js";
import { angleOfAttack, apparentSpeed, apparentWind, sailDrag, sailLift } from "./aero.js";
import { SETTINGS } from "./commands.js";
import { moduleOf } from "./hull.js";
import { LIFT, liftCapacity, loadWeight, remainingLift, withinLiftLimit } from "./lift.js";
import { stats } from "./parts.js";

// The fixed simulation tick. sim.js re-exports it.
export const DT = 1 / 60;
// Effective sail area in m^2 for the aero force model.
const SAIL_AREA = 12;
// Fraction of the cross-track (sideways) sail force that reaches the hull as
// leeway; the keel resists the rest. shortcut: constant, not a function of hull
// shape or speed - refine when the hull models lateral resistance.
const SAIL_LEEWAY = 0.35;
// Rudder authority rises with apparent airflow and saturates at RUDDER_FULL
// (m/s); RUDDER_FLOOR keeps a minimum bite so a near-stationary ship can still
// be nudged. RUDDER_FULL sits below the flight trials' airspeeds so their full-
// authority steering is unchanged. shortcut: a single speed scale, not a real
// stall curve. Per-fin leeway damping (fraction of sideways speed shed per
// second), capped by FIN_MAX across all fins.
const RUDDER_FULL = 2;
const RUDDER_FLOOR = 0.78;
const FIN_DAMP = 1.1;
const FIN_MAX = 0.85;
export const TERMS = ["thrust", "lift", "sail"];

const zero = () => ({ x: 0, y: 0, z: 0 });

// A sail setting within its command range. `missing` applies when the field is
// absent, as on states created before it existed; `unreadable` when it is not a
// finite number.
function setting(value, name, missing, unreadable) {
  if (value === undefined || value === null) return missing;
  if (!Number.isFinite(value)) return unreadable;
  const [low, high] = SETTINGS[name];
  return Math.max(low, Math.min(high, value));
}

// True when the ship carries a mast or sail to drive. The fixed starter rig is
// the "mast" part; a custom hull raises a "sail" module.
function hasMast(parts) {
  return parts.mast?.type === "mast" || moduleOf(parts, "sail") !== undefined;
}

// Number of fins fitted. None means fly skips leeway damping entirely, so a
// hull without a fin behaves exactly as before.
function finCount(parts) {
  let n = 0;
  for (const p of Object.values(parts)) if (p.type === "fin") n++;
  return n;
}

// Installed lift pods as { type, health }, read from the ship's parts. An empty
// list means no pods fitted, and fly keeps the original hover behaviour.
function liftPods(parts) {
  const pods = [];
  for (const p of Object.values(parts)) {
    if (Object.hasOwn(LIFT, p.type)) pods.push({ type: p.type, health: p.health });
  }
  return pods;
}

// Engine pods push along the bow with the smoothed drive demand.
export function thrustTerm(ship, handling) {
  return {
    force: { x: ship.drive * handling.acceleration * handling.mass, y: 0, z: 0 },
    torque: zero(),
  };
}

// Wind on a trimmed, reefed sail. Drag acts downwind and lift at right angles to
// it. Their sum splits into drive along the heading, applied in full, and leeway
// across it, of which only SAIL_LEEWAY reaches the hull; the keel resists the rest.
export function sailTerm(ship) {
  const { wind, vel, yaw } = ship;
  if (!(wind.x || wind.z) || !hasMast(ship.parts)) return null;
  const apparent = apparentWind(wind, { x: vel.x, z: vel.z });
  const speed = apparentSpeed(apparent);
  if (speed <= 1e-9) return null;
  // Trim offsets the sail chord from the hull heading; reef scales the working
  // area. Defaults (0, 1) leave the force exactly as before. Out-of-range values
  // are clamped, and an unreadable reef or trim cannot produce a NaN force: a
  // non-finite reef furls the sail and a non-finite trim sheets it to the hull.
  const area = SAIL_AREA * setting(ship.reef, "reef", 1, 0);
  const aoa = angleOfAttack(apparent, -yaw + setting(ship.sailTrim, "trim", 0, 0));
  const liftN = sailLift(speed, aoa, area);
  const dragN = sailDrag(speed, aoa, area);
  const dirx = apparent.x / speed,
    dirz = apparent.z / speed;
  const fx = dragN * dirx - liftN * dirz;
  const fz = dragN * dirz + liftN * dirx;
  // World force into ship-local axes: +X along the bow, +Z to starboard.
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const along = fx * c - fz * s;
  const cross = fx * s + fz * c;
  return { force: { x: along, y: 0, z: SAIL_LEEWAY * cross }, torque: zero() };
}

// Add the named terms. A missing or null term contributes zero.
export function sumTerms(terms) {
  const total = { force: zero(), torque: zero() };
  for (const name of TERMS) {
    const term = terms[name];
    if (!term) continue;
    for (const axis of ["x", "y", "z"]) {
      total.force[axis] += term.force[axis];
      total.torque[axis] += term.torque[axis];
    }
  }
  return total;
}

// Apply a ship-local force for one tick. The model is level: force rotates by
// heading only, matching how thrust and sail have always been applied.
function applyForce(ship, force, mass) {
  const c = Math.cos(ship.yaw),
    s = Math.sin(ship.yaw);
  ship.vel.x += ((force.x * c + force.z * s) / mass) * DT;
  ship.vel.y += (force.y / mass) * DT;
  ship.vel.z += ((force.z * c - force.x * s) / mass) * DT;
}

// Lift pods move the hover target the pilot climbs or descends toward. With too
// little capacity for the ship's weight, the target sinks regardless of input.
function liftControl(ship, handling, lift) {
  const pods = liftPods(ship.parts);
  if (pods.length === 0) {
    // No lift pods fitted: original hover/altitude behaviour, unchanged.
    ship.altitude = Math.max(-12, Math.min(12, ship.altitude + lift * handling.climb * DT));
    return;
  }
  const capacity = liftCapacity(pods);
  const weight = loadWeight(handling.mass);
  if (withinLiftLimit(capacity, weight)) {
    // Enough lift to answer the pilot: climb, hold or descend on command.
    ship.altitude = Math.max(-12, Math.min(12, ship.altitude + lift * handling.climb * DT));
  } else {
    // Overloaded: the lift deficit forces a descent the pilot cannot arrest,
    // and a bigger shortfall sinks faster. remainingLift is negative here.
    const deficit = -remainingLift(capacity, weight) / weight; // fraction in (0, 1]
    ship.altitude = Math.max(-12, ship.altitude - deficit * handling.climb * DT);
  }
}

export function fly(ship, time, { thrust = 0, steer = 0, lift = 0 }) {
  if (ship.moored) {
    // Moored to a dock: hold the berth, cancelling wind and gravity drift.
    // shortcut: a hard hold (snaps velocity to zero and re-seats the berth);
    // a sprung mooring line that lets the hull swing is a follow-up.
    ship.vel.setScalar(0);
    ship.pos.set(ship.moored.x, ship.moored.y, ship.moored.z);
    ship.turn = 0;
    return;
  }
  const handling = stats(ship.parts);
  ship.drive += (thrust - ship.drive) * DT * 2.8;
  ship.spin += (4 + ship.drive * 24) * DT;
  // Rudder authority scales with apparent airflow over the control surface: a
  // ship moving fast (or in a strong breeze) answers the helm fully, a near-
  // stationary one only weakly. At the flight trials' airspeeds airflow exceeds
  // RUDDER_FULL, so authority is 1 and their steering is unchanged.
  const airflow = apparentSpeed(apparentWind(ship.wind, { x: ship.vel.x, z: ship.vel.z }));
  const authority = Math.max(RUDDER_FLOOR, Math.min(1, airflow / RUDDER_FULL));
  ship.turn +=
    (-steer * handling.turn * authority + handling.bias * ship.drive - ship.turn) * 3 * DT;
  ship.yaw += ship.turn * DT;
  // 1. Forces applied before drag.
  const preDragForce = sumTerms({ thrust: thrustTerm(ship, handling) });
  applyForce(ship, preDragForce.force, handling.mass);
  // 2. Yaw and bank controllers.
  const forward = new Vector3(Math.cos(ship.yaw), 0, -Math.sin(ship.yaw));
  const tilt = -ship.turn * (0.055 + Math.min(0.12, Math.abs(ship.vel.dot(forward)) * 0.018));
  // High loads reduce the righting moment. Keep enough restoring force for
  // even a fully covered upper deck to recover when the pilot lets go.
  const stability = 1 - Math.min(0.44, Math.max(0, handling.height) * 0.52);
  ship.rollRate += (16 * (tilt - stability * ship.bank) - 5.6 * stability * ship.rollRate) * DT;
  ship.bank += ship.rollRate * DT;
  // 3. Horizontal drag.
  ship.vel.x *= 1 - DT * handling.drag;
  ship.vel.z *= 1 - DT * handling.drag;
  // 4. Forces applied after drag, from the post-drag velocity.
  const postDragForce = sumTerms({ sail: sailTerm(ship) });
  applyForce(ship, postDragForce.force, handling.mass);
  // Each sum also carries torque, which stays unapplied until hulls have inertia.
  // A fin bites the air and bleeds off sideways drift (leeway). With no fin
  // fitted the velocity is untouched, so finless hulls fly exactly as before.
  const fins = finCount(ship.parts);
  if (fins > 0) {
    const crossx = -forward.z; // starboard unit in the x-z plane
    const crossz = forward.x;
    const side = ship.vel.x * crossx + ship.vel.z * crossz;
    const shed = Math.min(FIN_MAX, fins * FIN_DAMP) * DT;
    ship.vel.x -= side * shed * crossx;
    ship.vel.z -= side * shed * crossz;
  }
  // 5. Lift control, then 6. hover and position integration.
  liftControl(ship, handling, lift);
  const hover = ship.altitude + 0.32 * Math.sin(time * 1.1) + 0.12 * Math.sin(time * 1.87);
  ship.vel.y += (4.4 * (hover - ship.pos.y) - 2.15 * ship.vel.y) * DT;
  ship.pos.addScaledVector(ship.vel, DT);
}
