import { catalog, custom, engines, moduleOf, pieces } from "./hull.js";
export { engines };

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
  const mass =
    800 +
    pieces(parts).reduce((sum, [, p]) => sum + catalog[p.type].mass, 0) +
    engines[port.type].mass +
    engines[starboard.type].mass;
  const left = (engines[port.type].thrust * port.health) / 100;
  const right = (engines[starboard.type].thrust * starboard.health) / 100;
  const agility = 1000 / mass;
  return {
    mass,
    acceleration: (left + right) / mass,
    bias: (right - left) * 0.0001 * agility,
    turn: 1.25 * agility * (0.6 + 0.004 * mast.health),
    climb: 4 * agility,
    drag: 0.72 + (100 - hull.health) * 0.004,
  };
}

export function damage(parts, { part, speed }) {
  const struck = parts[part];
  if (speed <= 3 || struck.type === "empty") return;
  struck.health = Math.max(0, struck.health - Math.round((speed - 3) * 12));
}

// Use moments about the assembled center. A wide frame resists yaw.
function hullStats(parts) {
  const blocks = pieces(parts);
  let mass = 0,
    x = 0,
    z = 0,
    wear = 0;
  for (const [, p] of blocks) {
    const kg = catalog[p.type].mass;
    mass += kg;
    x += p.x * kg;
    z += p.z * kg;
    if (!engines[p.type]) wear += kg * (1 - p.health / 100);
  }
  x /= mass;
  z /= mass;
  let force = 0,
    torque = 0,
    inertia = 0;
  for (const [, p] of blocks) {
    const dx = p.x - x,
      dz = p.z - z;
    inertia += catalog[p.type].mass * (dx * dx + dz * dz + 1 / 6);
    const thrust = ((engines[p.type]?.thrust ?? 0) * p.health) / 100;
    force += thrust;
    torque += thrust * dz;
  }
  const agility = Math.min(1.45, Math.sqrt(4600 / inertia));
  const sail = moduleOf(parts, "sail");
  return {
    mass,
    center: { x, z },
    inertia,
    acceleration: Math.min(14, force / mass),
    turn: 1.25 * agility * (0.6 + 0.004 * (sail?.health ?? 0)),
    bias: Math.max(-0.6, Math.min(0.6, (torque / (inertia + 1200)) * 0.24)),
    climb: Math.min(6, 4000 / mass),
    drag: 0.72 + (0.55 * wear) / mass,
  };
}
