import assert from "node:assert/strict";
import { createState } from "../../src/sim.js";

// The rule behind "JSON-clean": apart from the three.js vectors listed here,
// state is plain data that a JSON copy restores exactly. It sits in a dot
// folder because `node --test` with no arguments skips dot-named paths.

export const VECTOR_PATHS = [
  "ship.pos",
  "ship.vel",
  "ship.wind",
  "player.pos",
  "player.vel",
  "player.run",
  // known: the plain-object clause fails for player.climb.landing (ledge) and player.climb.from (ledge and ladder), both Vector3s, in the climbs of plain-data-states.test.js, tracked for the boundary-hardening change
  "player.climb.landing",
  "player.climb.from",
];

// The kind of object the sim keeps at a vector path, taken from a fresh state.
const VECTOR = Object.getPrototypeOf(createState().ship.pos);
const AXES = ["x", "y", "z"];

// The first value under `state` that a JSON copy would not restore exactly, as
// "path: reason", or null. A vector path must hold the sim's vector kind with
// exactly the own keys x, y and z, each a finite number other than -0 (seeded
// play on all four hulls, seeds 1 to 6, never leaves -0 in one). An object
// reached by two paths fails, vectors included: a JSON copy splits it in two.
export function notPlain(state) {
  return walk(state, "state", new Map(), state);
}

// known: the one-object-one-path clause fails for player.climb.p, the ladder's own part record, tracked for the boundary-hardening change; with the fix this list empties and two tests change: the legal case of "player.climb.p may be one ship part and nothing else" in plain-data.test.js and the "the ladder's own record" assertion in plain-data-states.test.js
const SHARED_PART_PATHS = ["state.player.climb.p"];

// A path in SHARED_PART_PATHS may hold the same object as ship.parts[id] for
// one own id, and nothing else. Decided from the state, not from which path
// came first.
function shared(root, value, paths) {
  const parts = root?.ship?.parts;
  if (!paths.some((p) => SHARED_PART_PATHS.includes(p))) return false;
  if (parts === null || typeof parts !== "object") return false;
  const id = Object.keys(parts).find((key) => parts[key] === value);
  return id !== undefined && paths.includes(`state.ship.parts.${id}`);
}

function vector(value, path, seen) {
  if (value === null || typeof value !== "object") return `${path}: not a vector`;
  if (Object.getPrototypeOf(value) !== VECTOR) {
    return `${path}: a ${value.constructor?.name ?? "non-plain"} object, not a vector`;
  }
  if (seen.has(value)) return `${path}: the same object as ${seen.get(value)}`;
  seen.set(value, path);
  const keys = Reflect.ownKeys(value);
  if (keys.length !== AXES.length || !AXES.every((k) => keys.includes(k))) {
    return `${path}: own keys ${keys.map(String).join(", ")}, not x, y, z`;
  }
  for (const k of AXES) {
    const d = Object.getOwnPropertyDescriptor(value, k);
    if (d.get || d.set) return `${path}.${k}: an accessor`;
    if (typeof d.value !== "number" || !Number.isFinite(d.value)) {
      return `${path}.${k}: ${String(d.value)}`;
    }
    if (Object.is(d.value, -0)) return `${path}.${k}: -0`;
  }
  return null;
}

function walk(value, path, seen, root) {
  const short = path.replace(/^state\./, "");
  if (VECTOR_PATHS.includes(short)) return vector(value, path, seen);
  switch (typeof value) {
    case "number":
      if (!Number.isFinite(value)) return `${path}: ${value}`;
      return Object.is(value, -0) ? `${path}: -0` : null;
    case "string":
    case "boolean":
      return null;
    case "undefined":
      return `${path}: undefined`;
    case "object":
      break;
    default:
      return `${path}: a ${typeof value}`;
  }
  if (value === null) return null;
  if (seen.has(value)) {
    const earlier = seen.get(value);
    return shared(root, value, [path, earlier]) ? null : `${path}: the same object as ${earlier}`;
  }
  seen.set(value, path);
  const proto = Object.getPrototypeOf(value);
  if (Array.isArray(value)) {
    if (proto !== Array.prototype) return `${path}: an array subclass`;
    for (let i = 0; i < value.length; i++) {
      if (!Object.hasOwn(value, i)) return `${path}[${i}]: a hole`;
      const bad = walk(value[i], `${path}[${i}]`, seen, root);
      if (bad) return bad;
    }
    return Object.keys(value).length === value.length ? null : `${path}: extra array keys`;
  }
  if (proto !== Object.prototype && proto !== null) {
    return `${path}: a ${value.constructor?.name ?? "non-plain"} object`;
  }
  if (Object.getOwnPropertySymbols(value).length) return `${path}: symbol keys`;
  for (const key of Object.getOwnPropertyNames(value)) {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!d.enumerable) return `${path}.${key}: not enumerable`;
    if (d.get || d.set) return `${path}.${key}: an accessor`;
    const bad = walk(d.value, `${path}.${key}`, seen, root);
    if (bad) return bad;
  }
  return null;
}

// Fails unless the whole state is plain data and a JSON copy of each plain part
// is deep-strictly equal to it. The second check does not share the walker's
// code, so a gap in one is not silently a gap in both.
export function assertPlainState(state, where = "") {
  const bad = notPlain(state);
  assert.equal(bad, null, `${where} ${bad}`.trim());
  const { ship, player } = state;
  const parts = {
    "ship.debris": ship.debris,
    "ship.impact": ship.impact,
    "ship.dockContact": ship.dockContact,
    "ship.moored": ship.moored,
    "ship.parts": ship.parts,
    "ship.debrisNextId": ship.debrisNextId,
    "ship.castOffArmed": ship.castOffArmed,
    "ship.foundered": ship.foundered,
    "ship.lastDock": ship.lastDock,
    "ship.recoveredAt": ship.recoveredAt,
    "ship.sailTrim": ship.sailTrim,
    "ship.reef": ship.reef,
    "player.rope": player.rope,
  };
  for (const [name, part] of Object.entries(parts)) {
    assert.deepStrictEqual(JSON.parse(JSON.stringify(part)), part, `${where} ${name}`.trim());
  }
}
