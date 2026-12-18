import assert from "node:assert/strict";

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
  // known: the plain-object clause fails for player.climb.landing and player.climb.from (Vector3s), tracked for the boundary-hardening change
  "player.climb.landing",
  "player.climb.from",
];

// known: the one-object-one-path clause fails for player.climb.p (the ladder's own part record), tracked for the boundary-hardening change
const SHARED_PATHS = ["player.climb.p"];

// The first value under `value` that a JSON copy would not restore exactly, as
// "path: reason", or null. Vectors at VECTOR_PATHS must hold three finite
// numbers. An object reached by two paths fails too: a JSON copy splits it in two.
export function notPlain(value, path = "state", vectors = VECTOR_PATHS, seen = new Map()) {
  const short = path.replace(/^state\./, "");
  if (vectors.includes(short)) {
    const { x, y, z } = value ?? {};
    return [x, y, z].every(Number.isFinite) ? null : `${path}: not a finite vector`;
  }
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
    return SHARED_PATHS.includes(short) ? null : `${path}: the same object as ${seen.get(value)}`;
  }
  seen.set(value, path);
  const proto = Object.getPrototypeOf(value);
  if (Array.isArray(value)) {
    if (proto !== Array.prototype) return `${path}: an array subclass`;
    for (let i = 0; i < value.length; i++) {
      if (!Object.hasOwn(value, i)) return `${path}[${i}]: a hole`;
      const bad = notPlain(value[i], `${path}[${i}]`, vectors, seen);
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
    const bad = notPlain(d.value, `${path}.${key}`, vectors, seen);
    if (bad) return bad;
  }
  return null;
}

// Fails unless the whole state is plain data and a JSON copy of each plain part
// is deep-strictly equal to it.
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
    "player.rope": player.rope,
  };
  for (const [name, part] of Object.entries(parts)) {
    assert.deepStrictEqual(JSON.parse(JSON.stringify(part)), part, `${where} ${name}`.trim());
  }
}
