// Tick-stamped action commands. A command is plain data, so a replay trace or a
// server can supply it without importing browser code:
//
//   { type: "helm" }                 toggle the helm
//   { type: "grapple", anchor }      attach or switch the line
//   { type: "release" }              let go of the line
//   { type: "climb" }                start climbing a nearby ladder
//
// `anchor` is a hook number, { fixed: [x, y, z] } or { local: [x, y, z], part },
// the same encoding snapshots use. The step that advances `state.tick` from t to
// t + 1 applies the commands stamped t, before any movement, in list order. At
// most one command of each type is considered per tick: the first claims the
// type's slot, even if it is unusable, and later ones are ignored.
// Malformed or unknown commands are ignored rather than thrown, so bad data
// cannot stop a tick loop. This module validates; `sim.js` applies.

import { Vector3 } from "../vendor/three.core.min.js";

export const COMMAND_TYPES = ["helm", "grapple", "release", "climb"];

const axis = (value) => (Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0);

// Read one tick's continuous input. Non-finite or non-numeric values become 0
// and `jump` must be exactly true. Helm and reel axes clamp to [-1, 1]. The
// walking direction keeps its heading: camera rotation in game.js legitimately
// produces components up to √2, and those pass through untouched so results do
// not change. A larger vector is scaled down as a whole rather than per
// component, and step() then limits it to unit length as before.
const WALK_LIMIT = 2;
export function readInput(input) {
  const raw = input && typeof input === "object" ? input : {};
  let x = Number.isFinite(raw.x) ? raw.x : 0;
  let z = Number.isFinite(raw.z) ? raw.z : 0;
  const largest = Math.max(Math.abs(x), Math.abs(z));
  if (largest > WALK_LIMIT) {
    x /= largest;
    z /= largest;
  }
  return {
    x,
    z,
    jump: raw.jump === true,
    reel: axis(raw.reel),
    thrust: axis(raw.thrust),
    steer: axis(raw.steer),
    lift: axis(raw.lift),
  };
}

const point = (data) =>
  Array.isArray(data) && data.length === 3 && data.every(Number.isFinite)
    ? new Vector3(data[0], data[1], data[2])
    : null;

// Decode an anchor against the installed parts and the number of fixed hooks.
// Returns the sim's internal anchor or null when the data is unusable.
export function readAnchor(data, parts, hookCount) {
  if (typeof data === "number")
    return Number.isInteger(data) && data >= 0 && data < hookCount ? data : null;
  if (!data || typeof data !== "object") return null;
  if (Object.hasOwn(data, "fixed")) {
    const fixed = point(data.fixed);
    return fixed && { fixed };
  }
  const local = point(data.local);
  if (!local) return null;
  if (data.part === undefined) return { local };
  if (typeof data.part !== "string" || !Object.hasOwn(parts, data.part)) return null;
  return { local, part: data.part };
}

// Validate one tick's commands. Returns [{ type, anchor? }] in list order, with
// only the first command of each type considered and unusable entries removed.
export function readCommands(list, parts, hookCount) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const accepted = [];
  for (const command of list) {
    const type = command?.type;
    if (typeof type !== "string" || !COMMAND_TYPES.includes(type) || seen.has(type)) continue;
    // The first command of a type claims that type's slot for the tick, even if
    // its fields turn out to be unusable.
    seen.add(type);
    const anchor = type === "grapple" ? readAnchor(command.anchor, parts, hookCount) : undefined;
    if (anchor === null) continue;
    accepted.push(anchor === undefined ? { type } : { type, anchor });
  }
  return accepted;
}
