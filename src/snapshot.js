// Plain-data snapshot and restore for the authoritative simulation state.
//
// The live state holds Three.js Vector3 instances and, while a player is roped
// or climbing, references into the part graph, so it is not itself a network
// format. An authoritative server needs a serializable form with stable IDs to
// replicate state to clients, let a disconnected player reconnect, and compare
// ticks. These functions convert between the live aggregate and plain JSON-safe
// data with no renderer, wall clock or browser input.
//
// Fields are listed explicitly rather than cloned wholesale: a per-connection
// secret or reconnect token added to the state later can never leak into a
// snapshot by accident (multiplayer-security I8).
//
// Version 1 captures the full ship and the player's pose, velocity and movement
// flags, which replay deterministically through `step`. Active rope and ladder
// tether state is not yet serialized; a restored player is untethered. That is
// a safe reconnect fallback and the one documented gap to close with the
// network seam.

import { Vector3 } from "../vendor/three.core.min.js";

const vec = (v) => ({ x: v.x, y: v.y, z: v.z });
const unvec = (o) => new Vector3(o.x, o.y, o.z);

// Part records are already plain data ({ type, x, y, z, rotation, health,
// material? }) keyed by a stable cell ID, so a shallow copy per part preserves
// the graph without aliasing the live objects.
function copyParts(parts) {
  const out = {};
  for (const [id, part] of Object.entries(parts)) out[id] = { ...part };
  return out;
}

// Serialize the authoritative state to a plain, JSON-safe object.
export function snapshot(state) {
  const { ship, player } = state;
  return {
    v: 1,
    time: state.time,
    piloting: state.piloting === true,
    ship: {
      pos: vec(ship.pos),
      vel: vec(ship.vel),
      wind: vec(ship.wind),
      yaw: ship.yaw,
      turn: ship.turn,
      bank: ship.bank,
      rollRate: ship.rollRate,
      drive: ship.drive,
      altitude: ship.altitude,
      spin: ship.spin,
      impact: ship.impact ? { ...ship.impact } : null,
      parts: copyParts(ship.parts),
    },
    player: {
      pos: vec(player.pos),
      vel: vec(player.vel),
      run: vec(player.run),
      grounded: player.grounded === true,
      onIsland: player.onIsland === true,
      airJump: player.airJump === true,
    },
  };
}

// Rebuild a live state from a snapshot. The result has the same shape as
// `createState()` output and is ready to hand straight to `step`.
export function restore(data) {
  const s = data.ship;
  const p = data.player;
  return {
    time: data.time,
    piloting: data.piloting === true,
    ship: {
      pos: unvec(s.pos),
      vel: unvec(s.vel),
      wind: unvec(s.wind),
      yaw: s.yaw,
      turn: s.turn,
      bank: s.bank,
      rollRate: s.rollRate,
      drive: s.drive,
      altitude: s.altitude,
      spin: s.spin,
      impact: s.impact ? { ...s.impact } : null,
      parts: copyParts(s.parts),
    },
    player: {
      pos: unvec(p.pos),
      vel: unvec(p.vel),
      run: unvec(p.run),
      grounded: p.grounded === true,
      onIsland: p.onIsland === true,
      airJump: p.airJump === true,
      // v1: tether state is not replicated; a reconnecting player is untethered.
      rope: null,
    },
  };
}
