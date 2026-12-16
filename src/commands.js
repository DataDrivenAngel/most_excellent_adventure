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
// most one usable command of each type applies per tick; later ones are ignored.
// Malformed or unknown commands are ignored rather than thrown, so bad data
// cannot stop a tick loop. This module validates; `sim.js` applies.

import { Vector3 } from "../vendor/three.core.min.js";

export const COMMAND_TYPES = ["helm", "grapple", "release", "climb"];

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
// unusable entries removed and only the first usable command of each type kept.
export function readCommands(list, parts, hookCount) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const accepted = [];
  for (const command of list) {
    const type = command?.type;
    if (typeof type !== "string" || !COMMAND_TYPES.includes(type) || seen.has(type)) continue;
    const anchor = type === "grapple" ? readAnchor(command.anchor, parts, hookCount) : undefined;
    if (anchor === null) continue;
    seen.add(type);
    accepted.push(anchor === undefined ? { type } : { type, anchor });
  }
  return accepted;
}
