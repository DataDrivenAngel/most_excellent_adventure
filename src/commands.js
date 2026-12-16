// Tick-stamped action commands. A command is plain internal data, so a replay
// trace or a server can supply it without importing browser code:
//
//   { type: "helm", active }         take (true) or leave (false) the helm
//   { type: "moor", active }         moor at (true) or cast off from (false) a dock
//   { type: "grapple", anchor }      attach the line, or switch it to a new anchor
//   { type: "release" }              let go of the line
//   { type: "climb" }                climb a nearby ladder, or else pull up a ledge
//
// helm and moor state the desired result rather than toggling, so delivering
// the same command twice never inverts state. `anchor` is a resolved internal
// anchor: a hook number, { fixed: [x, y, z] } or { local: [x, y, z], part }, the
// same encoding snapshots use. These are not network messages: a future server
// turns a client's target ID and aim into an anchor against its own geometry
// before building a command, and never forwards a client-supplied point.
//
// The step that advances `state.tick` from t to t + 1 applies the commands
// stamped t, before any movement, in list order. At most one command of each
// type is considered per tick: the first claims the type's slot, even if it is
// unusable, and later ones are ignored. grapple and release in the same tick
// contradict each other, so both are dropped; grapple alone already switches a
// held line. Malformed or unknown commands are ignored rather than thrown, so
// bad data cannot stop a tick loop. This module validates; `sim.js` applies.
// `install` is not a command yet: a part map carries runtime health, and its
// replay-safe form belongs to the Phase 9 build-command design.

import { Vector3 } from "../vendor/three.core.min.js";

export const COMMAND_TYPES = ["helm", "moor", "grapple", "release", "climb"];
const DESIRED = new Set(["helm", "moor"]);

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

// Validate one tick's commands. Returns [{ type, anchor?, active? }] in list
// order, with only the first command of each type considered, unusable entries
// removed and a contradictory grapple and release both dropped.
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
    if (DESIRED.has(type)) {
      if (typeof command.active === "boolean") accepted.push({ type, active: command.active });
    } else if (type === "grapple") {
      const anchor = readAnchor(command.anchor, parts, hookCount);
      if (anchor !== null) accepted.push({ type, anchor });
    } else accepted.push({ type });
  }
  if (seen.has("grapple") && seen.has("release"))
    return accepted.filter(({ type }) => type !== "grapple" && type !== "release");
  return accepted;
}
