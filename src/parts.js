import { crateMass } from "./cargo.js";
import {
  catalog,
  custom,
  engines,
  healthOf,
  massOf,
  materialOf,
  moduleOf,
  pieces,
} from "./hull.js";
export { engines };

// Mass a loaded cargo crate carries beyond its tare, in kg. The crate's catalog
// mass already covers the empty tare, so sum the contents with tare 0 to avoid
// counting it twice. A non-crate part, or a crate with no contents, adds 0.
function cargoMass(p) {
  return p.type === "crate" && Array.isArray(p.contents) ? crateMass(p.contents, 0) : 0;
}

// Heights are relative to the main deck. Access pieces span both levels.
// The fixed starter hull and rig are balanced at the deck datum.
function massHeight(p) {
  if (engines[p.type]) return -0.32;
  if (catalog[p.type].access) return 1;
  if (p.type === "sail") return 2.25;
  if (p.type === "helm") return 0.5;
  if (p.type === "keel") return -0.36;
  if (p.type === "riser") return 1.5;
  if (p.type === "panel") return p.y - 0.48;
  return p.y;
}

// Mass in kg, thrust in newtons. The intact starter accelerates at 8 m/s².
export const mounts = ["port", "starboard"];

export function starter() {
  return {
    hull: { type: "hull", health: 100 },
    mast: { type: "mast", health: 100 },
    port: { type: "cruise", health: 100 },
    starboard: { type: "cruise", health: 100 },
  };
}

export function stats(parts) {
  const { hull, mast, port, starboard } = parts;
  if (custom(parts)) return hullStats(parts);
  const pods = engines[port.type].mass + engines[starboard.type].mass;
  let mass = 800 + pods;
  let moment = -0.32 * pods;
  for (const [, p] of pieces(parts)) {
    const kg = massOf(p) + cargoMass(p);
    mass += kg;
    moment += kg * massHeight(p);
  }
  const left = (engines[port.type].thrust * healthOf(port)) / 100;
  const right = (engines[starboard.type].thrust * healthOf(starboard)) / 100;
  const agility = 1000 / mass;
  return {
    mass,
    height: moment / mass,
    acceleration: (left + right) / mass,
    bias: (right - left) * 0.0001 * agility,
    turn: 1.25 * agility * (0.6 + 0.004 * healthOf(mast)),
    climb: 4 * agility,
    drag: 0.72 + (100 - healthOf(hull)) * 0.004,
  };
}

// Closing speed (m/s) up to which a contact costs no health. The mooring check
// uses the same number as its speed limit, so "slow enough not to be hurt" and
// "slow enough to moor" are one speed a player can learn.
export const HARMLESS_SPEED = 3;

export function damage(parts, { part, speed }) {
  const struck = parts[part];
  if (speed <= HARMLESS_SPEED || struck.type === "empty") return;
  const loss = Math.round(((speed - HARMLESS_SPEED) * 12) / materialOf(struck).durability);
  struck.health = Math.max(0, healthOf(struck) - loss);
}

// Restore one part to full health, leaving every other part untouched. Dock
// repairs are free while supplies and crafting are parked, mirroring Repair all
// for a single part. Mutates in place like damage(); an unknown id is a no-op.
export function repairPart(parts, id) {
  if (parts[id]) parts[id].health = 100;
}

// Use moments about the assembled center. A wide frame resists yaw.
function hullStats(parts) {
  const blocks = pieces(parts);
  let mass = 0,
    x = 0,
    z = 0,
    moment = 0,
    wear = 0;
  for (const [, p] of blocks) {
    const structural = massOf(p);
    const kg = structural + cargoMass(p);
    mass += kg;
    moment += kg * massHeight(p);
    x += p.x * kg;
    z += p.z * kg;
    // Wear tracks structural damage, not cargo, so a crate's contents never change drag.
    if (!engines[p.type]) wear += structural * (1 - healthOf(p) / 100);
  }
  x /= mass;
  z /= mass;
  let force = 0,
    torque = 0,
    inertia = 0;
  for (const [, p] of blocks) {
    const dx = p.x - x,
      dz = p.z - z;
    inertia += massOf(p) * (dx * dx + dz * dz + 1 / 6);
    const thrust = ((engines[p.type]?.thrust ?? 0) * healthOf(p)) / 100;
    force += thrust;
    torque += thrust * dz;
  }
  const agility = Math.min(1.45, Math.sqrt(4600 / inertia));
  const sail = moduleOf(parts, "sail");
  return {
    mass,
    center: { x, z },
    height: moment / mass,
    inertia,
    acceleration: Math.min(14, force / mass),
    turn: 1.25 * agility * (0.6 + 0.004 * healthOf(sail)),
    bias: Math.max(-0.6, Math.min(0.6, (torque / (inertia + 1200)) * 0.24)),
    climb: Math.min(6, 4000 / mass),
    drag: 0.72 + (0.55 * wear) / mass,
  };
}
