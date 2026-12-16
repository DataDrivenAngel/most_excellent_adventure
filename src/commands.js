// Tick-stamped action commands. A command is plain internal data, so a replay
// trace or a server can supply it without importing browser code:
//
//   { type: "helm", active }         take (true) or leave (false) the helm
//   { type: "moor", active }         moor at (true) or cast off from (false) a dock
//   { type: "grapple", anchor }      attach the line, or switch it to a new anchor
//   { type: "release" }              let go of the line
//   { type: "climb" }                climb a nearby ladder, or else pull up a ledge
//   { type: "trim", value }          set the sail trim, radians, within ±TRIM_LIMIT
//   { type: "reef", value }          set the working sail area fraction, within [0, 1]
//
// helm, moor, trim and reef state the desired result rather than toggling, so
// delivering the same command twice never inverts state. A non-finite trim or
// reef value makes the command unusable; a finite one is clamped to its range. `anchor` is a resolved internal
// anchor: a hook number, { fixed: [x, y, z] } or { local: [x, y, z], part }, the
// same encoding snapshots use. These are not network messages: a future server
// turns a client's target ID and aim into an anchor against its own geometry
// before building a command, and never forwards a client-supplied point.
//
// One tick's list is one envelope. The step that advances `state.tick` from t
// to t + 1 applies the commands stamped t, before any movement, in declared
// order, so distinct actions such as release then grapple run in that order.
// An envelope may hold at most one action of each type: if any known type
// appears twice, the whole envelope is rejected before any action runs, so a
// failed grapple can never be followed by a second attempt. Malformed or
// unknown commands are ignored rather than thrown, so bad data cannot stop a
// tick loop. This module validates; `sim.js` applies.
// `install` is not a command yet: a part map carries runtime health, and its
// replay-safe form belongs to the Phase 9 build-command design.

import { Vector3 } from "../vendor/three.core.min.js";

export const COMMAND_TYPES = ["helm", "moor", "grapple", "release", "climb", "trim", "reef"];
const DESIRED = new Set(["helm", "moor"]);
// Sail settings: the trim offset from the bow, radians, and the area fraction.
export const TRIM_LIMIT = Math.PI / 2;
export const SETTINGS = { trim: [-TRIM_LIMIT, TRIM_LIMIT], reef: [0, 1] };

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

// Validate one tick's envelope. Returns [{ type, anchor?, active?, value? }] in declared
// order with unusable entries removed, or [] when a known type is repeated.
export function readCommands(list, parts, hookCount) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const accepted = [];
  for (const command of list) {
    const type = command?.type;
    if (typeof type !== "string" || !COMMAND_TYPES.includes(type)) continue;
    // A repeated type rejects the envelope, even if the first was unusable.
    if (seen.has(type)) return [];
    seen.add(type);
    if (DESIRED.has(type)) {
      if (typeof command.active === "boolean") accepted.push({ type, active: command.active });
    } else if (Object.hasOwn(SETTINGS, type)) {
      const [low, high] = SETTINGS[type];
      if (Number.isFinite(command.value))
        accepted.push({ type, value: Math.max(low, Math.min(high, command.value)) });
    } else if (type === "grapple") {
      const anchor = readAnchor(command.anchor, parts, hookCount);
      if (anchor !== null) accepted.push({ type, anchor });
    } else accepted.push({ type });
  }
  return accepted;
}
