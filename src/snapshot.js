// Plain-data snapshots of the simulation state. A snapshot holds only numbers,
// strings, booleans, arrays and plain objects, so it survives JSON unchanged and
// shares nothing with the live state. Restoring it and stepping both copies with
// the same inputs gives the same results, which replay, prediction and
// reconciliation rely on.
//
// The fields are listed explicitly rather than copied wholesale, so nothing that
// is not simulation state (connections, tokens, render objects) can ride along.
// Part records are plain data, including crate contents, and are deep-copied.
// `restore` trusts its input: use it for snapshots this code produced. Data from
// another machine must be validated at the transport boundary first.

import { Vector3 } from "../vendor/three.core.min.js";

export const SNAPSHOT_VERSION = 1;

const vec = (v) => [v.x, v.y, v.z];
const vector = ([x, y, z]) => new Vector3(x, y, z);

// Grapple anchors are a hook number, a fixed world point or a point on a part.
function anchorData(index) {
  if (typeof index === "number") return index;
  if (index.fixed) return { fixed: vec(index.fixed) };
  const data = { local: vec(index.local) };
  if (index.part !== undefined) data.part = index.part;
  return data;
}

function anchorFrom(data) {
  if (typeof data === "number") return data;
  if (data.fixed) return { fixed: vector(data.fixed) };
  const index = { local: vector(data.local) };
  if (data.part !== undefined) index.part = data.part;
  return index;
}

// A ladder climb refers to its ladder by object; store the ladder's part ID instead.
// A ledge climb carries its own landing point and needs no part.
function ladderId(parts, ladder) {
  for (const [id, p] of Object.entries(parts)) if (p === ladder) return id;
  throw new Error("Climb refers to a ladder that is not installed.");
}

export function snapshot(state) {
  const { ship, player } = state;
  const parts = {};
  for (const [id, p] of Object.entries(ship.parts)) parts[id] = structuredClone(p);
  const { rope, climb } = player;
  return {
    version: SNAPSHOT_VERSION,
    tick: state.tick,
    time: state.time,
    piloting: state.piloting,
    ship: {
      pos: vec(ship.pos),
      vel: vec(ship.vel),
      yaw: ship.yaw,
      turn: ship.turn,
      bank: ship.bank,
      rollRate: ship.rollRate,
      drive: ship.drive,
      altitude: ship.altitude,
      spin: ship.spin,
      wind: vec(ship.wind),
      sailTrim: ship.sailTrim,
      reef: ship.reef,
      moored: ship.moored && { ...ship.moored },
      debris: ship.debris.map(({ type, pos, vel, t }) => ({
        type,
        pos: vec(pos),
        vel: vec(vel),
        t,
      })),
      impact: ship.impact && { ...ship.impact },
      parts,
    },
    player: {
      pos: vec(player.pos),
      vel: vec(player.vel),
      run: vec(player.run),
      grounded: player.grounded,
      onIsland: player.onIsland,
      airJump: player.airJump,
      rope: rope ? { index: anchorData(rope.index), length: rope.length, pull: rope.pull } : null,
      climb: climb?.ledge
        ? {
            ledge: true,
            landing: vec(climb.landing),
            from: vec(climb.from),
            progress: climb.progress,
          }
        : climb
          ? {
              part: ladderId(ship.parts, climb.p),
              high: { x: climb.high.x, z: climb.high.z },
              down: climb.down,
              from: vec(climb.from),
              progress: climb.progress,
            }
          : null,
    },
  };
}

export function restore(data) {
  if (data?.version !== SNAPSHOT_VERSION) throw new Error("Unsupported snapshot version.");
  const { ship, player } = data;
  const parts = {};
  for (const [id, p] of Object.entries(ship.parts)) parts[id] = structuredClone(p);
  const { rope, climb } = player;
  if (climb && !climb.ledge && !Object.hasOwn(parts, climb.part))
    throw new Error("Snapshot climb refers to a missing ladder.");
  return {
    tick: data.tick,
    time: data.time,
    piloting: data.piloting,
    ship: {
      pos: vector(ship.pos),
      vel: vector(ship.vel),
      yaw: ship.yaw,
      turn: ship.turn,
      bank: ship.bank,
      rollRate: ship.rollRate,
      drive: ship.drive,
      altitude: ship.altitude,
      impact: ship.impact && { ...ship.impact },
      parts,
      spin: ship.spin,
      wind: vector(ship.wind),
      sailTrim: ship.sailTrim,
      reef: ship.reef,
      moored: ship.moored && { ...ship.moored },
      debris: (ship.debris ?? []).map(({ type, pos, vel, t }) => ({
        type,
        pos: vector(pos),
        vel: vector(vel),
        t,
      })),
    },
    player: {
      pos: vector(player.pos),
      vel: vector(player.vel),
      run: vector(player.run),
      grounded: player.grounded,
      onIsland: player.onIsland,
      airJump: player.airJump,
      rope: rope ? { index: anchorFrom(rope.index), length: rope.length, pull: rope.pull } : null,
      climb: climb?.ledge
        ? {
            ledge: true,
            landing: vector(climb.landing),
            from: vector(climb.from),
            progress: climb.progress,
          }
        : climb
          ? {
              p: parts[climb.part],
              high: { ...climb.high },
              down: climb.down,
              from: vector(climb.from),
              progress: climb.progress,
            }
          : null,
    },
  };
}
