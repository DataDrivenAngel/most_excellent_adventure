import { catalog, custom, pieces } from "./hull.js";
// Mass in kg, thrust in newtons. The intact starter accelerates at 8 m/s².
export const engines = {
  cruise: { name: "Cruise", mass: 100, thrust: 4000, color: 0x12506a },
  racing: { name: "Racing", mass: 175, thrust: 5900, color: 0xd84427 },
  light: { name: "Light", mass: 45, thrust: 2700, color: 0x41b89a },
  empty: { name: "Empty", mass: 0, thrust: 0 },
};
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
  if (custom(parts))
    return {
      mass: pieces(parts).reduce((sum, [, p]) => sum + catalog[p.type].mass, 0),
      acceleration: 0,
      climb: 0,
      bias: 0,
    };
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
