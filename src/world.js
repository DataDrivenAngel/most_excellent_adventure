import { Vector3 } from "../vendor/three.core.min.js";
import { WIND } from "./aero.js";
import { hullReach } from "./contact.js";
import { deckHeight } from "./hull.js";
import { shipContacts } from "./ship-contact.js";
import {
  beginShip,
  createState,
  DT,
  deckLocal,
  deckWorld,
  finishShip,
  moor,
  movePassenger,
  moveShip,
  passengerStart,
  recoverPassenger,
  sanitizeCommand,
  setOnDeck,
  velocityAt,
} from "./sim.js";
import { islands } from "./terrain.js";

export function createWorld() {
  return {
    time: 0,
    tick: 0,
    players: new Map(),
    ships: new Map(),
    contacts: new Set(),
    nextPlayer: 1,
    nextShip: 1,
  };
}

function spawnShip(world) {
  const { ship } = createState();
  ship.id = world.nextShip++;
  ship.pilot = null;
  ship.generation = 0;
  ship.editor = null;
  ship.revision = 0;
  ship.wind.set(WIND.x, 0, WIND.z);
  let x = 0;
  while (
    [...world.ships.values()].some((s) => s.pos.distanceTo(ship.pos) < hullReach(s.parts) + 9) ||
    (x && islands.some((i) => Math.hypot(i.x - x, i.z) < i.r * 1.3 + 9))
  ) {
    x -= 20;
    ship.pos.x = x;
  }
  moor({ ship });
  world.ships.set(ship.id, ship);
  return ship;
}

export function addPlayer(world, name, crew = 0) {
  const ship = crew ? world.ships.get(crew) : spawnShip(world);
  if (!ship) return null;
  const { player: p } = createState();
  p.id = world.nextPlayer++;
  p.name = name;
  p.active = true;
  p.yaw = -Math.PI / 2;
  // One home ship per crew. frame is the physical ship used by the movement solver.
  p.crew = ship.id;
  p.frame = ship.id;
  p.pos.x += ((p.id - 1) % 4) * 0.82;
  p.pos.z -= Math.floor(((p.id - 1) % 12) / 4) * 0.88;
  p.pos.copy(deckWorld(ship, p.pos));
  if (ship.parts.hull.type === "keel") setOnDeck({ player: p, ship }, new Vector3());
  world.players.set(p.id, p);
  return p;
}

export function view(world, player) {
  const ship = world.ships.get(player.frame);
  return { time: world.time, player, ship, piloting: ship.pilot === player.id };
}

export function assignPilot(ship, id) {
  if (ship.pilot === id) return;
  ship.pilot = id;
  ship.generation++;
}

function advanceHull(world, ship, commands) {
  const player = world.players.get(ship.pilot) ?? createState().player;
  const piloting = ship.pilot !== null;
  const command = sanitizeCommand(commands.get(ship.pilot));
  const frame = { ship, player, piloting, time: world.time };
  const previous = ship.recoveredAt;
  beginShip(frame, command);
  const old = { pos: ship.pos.clone(), bank: ship.bank, yaw: ship.yaw };
  moveShip(frame, command, piloting);
  return { ...frame, old, recovered: previous !== ship.recoveredAt, hadPilot: piloting };
}

function landOnAnother(frames, player, before) {
  let best = null;
  for (const { ship, old } of frames.values()) {
    if (ship.id === player.frame || player.pos.distanceToSquared(ship.pos) > 625) continue;
    const from = deckLocal(old, before),
      to = deckLocal(ship, player.pos);
    const height = deckHeight(ship.parts, from, to, ship.bank, false);
    if (height === null) continue;
    const lift = (height - to.y) / Math.cos(ship.bank);
    if (!best || best.lift < lift) best = { ship, lift };
  }
  if (!best) return;
  const { ship, lift } = best;
  player.frame = ship.id;
  player.pos.y += lift;
  player.grounded = player.airJump = true;
  player.onIsland = false;
  player.rope = null;
  player.run.copy(player.vel).sub(velocityAt(ship, player.pos));
  player.run.y = 0;
  player.run.clampLength(0, 7);
  player.vel.y = velocityAt(ship, player.pos).y;
}

function passenger(world, frames, p, input) {
  const f = frames.get(p.frame);
  if (p === f.player && f.setDown) return;
  const state = view(world, p);
  if (f.recovered)
    recoverPassenger(state, !p.onIsland && (p.grounded || !!p.climb), deckLocal(f.old, p.pos));
  if (p.climb?.p && !Object.values(f.ship.parts).includes(p.climb.p)) p.climb = null;
  const start = passengerStart({ ship: f.old, player: p });
  const before = p.pos.clone();
  movePassenger(state, sanitizeCommand(input), start, state.piloting);
  if (!p.grounded && !p.climb) landOnAnother(frames, p, before);
}

export function stepWorld(world, commands = new Map()) {
  const frames = new Map();
  for (const ship of world.ships.values()) frames.set(ship.id, advanceHull(world, ship, commands));
  world.contacts = shipContacts(frames.values(), world.contacts);
  for (const frame of frames.values()) {
    frame.setDown = !finishShip(frame, frame.hadPilot);
    if (!frame.piloting) assignPilot(frame.ship, null);
    if (!frame.ship.moored) frame.ship.editor = null;
  }
  world.time += DT;
  world.tick++;
  for (const p of world.players.values()) passenger(world, frames, p, commands.get(p.id));
}
