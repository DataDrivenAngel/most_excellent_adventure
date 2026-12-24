import { Vector3 } from "../../vendor/three.core.min.js";
import { createState, deckLocal, deckWorld } from "../sim.js";
import { createWorld } from "../world.js";

const base = createState();
const shipKeys = [...Object.keys(base.ship), "id", "revision", "pilot", "generation", "editor"];
const playerKeys = [...Object.keys(base.player), "id", "frame", "crew", "name", "active", "yaw"];
const pick = (item, keys) => Object.fromEntries(keys.map((k) => [k, item[k]]));
export function shipData(ship) {
  return pick(ship, shipKeys);
}
export function playerData(p, ship) {
  const data = pick(p, playerKeys);
  if (p.climb?.p) {
    const ladder = Object.keys(ship.parts).find((id) => ship.parts[id] === p.climb.p);
    data.climb = { ...p.climb, p: undefined, ladder };
  }
  return data;
}
const vec = (v) => new Vector3(v.x, v.y, v.z);
export function reviveShip(s) {
  return { ...s, pos: vec(s.pos), vel: vec(s.vel), wind: vec(s.wind) };
}
export function revivePlayer(p, ship) {
  const climb = p.climb && { ...p.climb, from: vec(p.climb.from) };
  if (climb?.landing) climb.landing = vec(climb.landing);
  if (climb?.ladder) {
    climb.p = ship.parts[climb.ladder];
    delete climb.ladder;
  }
  return { ...p, pos: vec(p.pos), vel: vec(p.vel), run: vec(p.run), climb };
}
export function snapshot(w) {
  return structuredClone({
    tick: w.tick,
    time: w.time,
    nextPlayer: w.nextPlayer,
    nextShip: w.nextShip,
    contacts: [...w.contacts],
    ships: Array.from(w.ships.values(), shipData),
    players: Array.from(w.players.values(), (p) => playerData(p, w.ships.get(p.frame))),
  });
}
export function restore(data) {
  const { tick, time, nextPlayer, nextShip } = data;
  const w = {
    ...createWorld(),
    tick,
    time,
    nextPlayer,
    nextShip,
    contacts: new Set(data.contacts),
  };
  for (const s of data.ships) w.ships.set(s.id, reviveShip(s));
  for (const p of data.players) w.players.set(p.id, revivePlayer(p, w.ships.get(p.frame)));
  return w;
}

// A reliable record changes on topology or state transitions. Continuous
// fields travel separately so packet loss never requires a delta chain.
export function shipSignature(s) {
  return JSON.stringify([
    s.revision,
    s.generation,
    s.editor,
    s.moored,
    s.impact,
    s.foundered,
    s.recoveredAt,
    s.sailTrim,
    s.reef,
    s.debrisNextId,
    s.dockingSpeed,
    s.trialRunning,
  ]);
}
export function playerSignature(p) {
  return JSON.stringify([p.frame, p.active, p.rope?.index, p.climb?.from]);
}
const axes = [
  "yaw",
  "turn",
  "bank",
  "rollRate",
  "drive",
  "altitude",
  "spin",
  "power",
  "fuel",
  "trialTime",
];
export function shipRow(s) {
  return [
    s.id,
    s.revision,
    ...s.pos.toArray(),
    ...s.vel.toArray(),
    ...axes.map((k) => s[k]),
    s.altitudeTarget ?? 99,
    +s.castOffArmed,
  ];
}
export function playerRow(p, s) {
  const deck = p.grounded && !p.onIsland;
  const flags = +deck + 2 * Number(p.onIsland) + 4 * Number(p.airJump);
  const pos = deck ? deckLocal(s, p.pos) : p.pos;
  return [
    -p.id,
    p.frame,
    ...pos.toArray(),
    ...p.vel.toArray(),
    ...p.run.toArray(),
    flags,
    p.yaw,
    p.rope?.length ?? 0,
    p.rope?.pull ?? 0,
    p.climb?.progress ?? 0,
  ];
}
export function applyShip(s, row) {
  s.pos.fromArray(row, 2);
  s.vel.fromArray(row, 5);
  axes.forEach((k, i) => {
    s[k] = row[i + 8];
  });
  s.altitudeTarget = row[18] === 99 ? null : row[18];
  s.castOffArmed = !!row[19];
}
export function applyPlayer(p, s, row) {
  p.pos.fromArray(row, 2);
  if (row[11] & 1) p.pos.copy(deckWorld(s, p.pos));
  p.vel.fromArray(row, 5);
  p.run.fromArray(row, 8);
  p.grounded = !!(row[11] & 3);
  p.onIsland = !!(row[11] & 2);
  p.airJump = !!(row[11] & 4);
  p.yaw = row[12];
  if (p.rope) {
    p.rope.length = row[13];
    p.rope.pull = row[14];
  }
  if (p.climb) p.climb.progress = row[15];
}
