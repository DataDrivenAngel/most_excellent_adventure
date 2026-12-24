import { addPlayer, assignPilot, createWorld, stepWorld } from "../world.js";
import { act, readInput } from "./commands.js";
import { poseCache, visibleRows } from "./interest.js";
import { packets, VERSION, warning } from "./protocol.js";
import { playerData, playerSignature, shipData, shipSignature } from "./snapshot.js";

const token = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");

function release(world, p) {
  for (const ship of world.ships.values()) {
    if (ship.pilot === p.id) assignPilot(ship, null);
    if (ship.editor === p.id) ship.editor = null;
  }
}

function enqueue(c, inputs) {
  if (!Array.isArray(inputs) || inputs.length > 4) return;
  for (const sample of inputs) {
    const input = readInput(sample);
    if (!input || input.seq <= c.last || c.inputs.length >= 30) continue;
    c.last = input.seq;
    c.inputs.push(input);
  }
}

function consume(c, w) {
  const p = c.player;
  const ship = w.ships.get(p.frame);
  if (c.inputs.length) {
    c.held = c.inputs.shift();
    c.tick = w.tick;
    c.ack = c.held.seq;
    p.yaw = c.held.yaw;
  }
  if (w.tick - c.tick >= 120 && ship.pilot === p.id) assignPilot(ship, null);
  if (
    !c.held ||
    w.tick - c.tick > 9 ||
    (ship.pilot === p.id && c.held.generation !== ship.generation)
  )
    return {};
  const held = c.held;
  c.held = { ...held, jump: false };
  return held;
}

export function session(send, validate, now = () => performance.now()) {
  const world = createWorld();
  const peers = new Map(),
    seats = new Map(),
    signatures = new Map();
  let epoch = 0;
  const broadcast = (m) => {
    for (const [id, c] of peers) if (c.sync) send(id, m);
  };
  const fail = (id, message) => send(id, { type: "error", message });
  function baseline(id) {
    send(id, { type: "begin", epoch });
    for (const ship of world.ships.values()) send(id, { type: "ship", ship: shipData(ship) });
    for (const p of world.players.values())
      send(id, { type: "player", player: playerData(p, world.ships.get(p.frame)) });
    send(id, { type: "sync", epoch });
  }
  function changed(key, value) {
    if (signatures.get(key) === value) return false;
    signatures.set(key, value);
    epoch++;
    return true;
  }
  function changes() {
    for (const s of world.ships.values())
      if (changed(s.id, shipSignature(s))) broadcast({ type: "ship", epoch, ship: shipData(s) });
    for (const p of world.players.values())
      if (changed(-p.id, playerSignature(p)))
        broadcast({ type: "player", epoch, player: playerData(p, world.ships.get(p.frame)) });
  }
  function hello(id, m) {
    if (m.version !== VERSION) return fail(id, "Different game versions. Refresh both browsers.");
    const c = {
      id,
      inputs: [],
      actions: [],
      last: 0,
      ack: 0,
      lastAction: 0,
      tick: world.tick,
      ranges: new Map(),
      sync: false,
    };
    peers.set(id, c);
    send(id, { type: "crews", ships: [...world.ships.keys()] });
  }
  function prepare(c, m) {
    if (c.sync) return;
    c.name = typeof m.name === "string" && m.name.trim() ? m.name.trim().slice(0, 24) : "Sailor";
    if (!Number.isSafeInteger(m.crew) || m.crew < 0) return fail(c.id, "Choose a valid crew.");
    c.crew = m.crew;
    c.profileId =
      typeof m.profileId === "string" && /^[a-f0-9]{32}$/.test(m.profileId) ? m.profileId : null;
    c.token = m.token;
    c.sync = true;
    baseline(c.id);
  }
  // Keep one fallback while welcome is in flight. Either token consumes both.
  function retire(seat) {
    seats.delete(seat.secret);
    seats.delete(seat.previous);
  }
  function activate(c) {
    if (!c.sync || c.player) return;
    const seat = seats.get(c.token);
    if (c.token && (!seat || seat.until <= now())) return fail(c.id, "Seat expired. Join again.");
    const p = seat?.player ?? addPlayer(world, c.name, c.crew);
    if (!p) return fail(c.id, "Unknown crew. Join again.");
    const replacement = !!seat && p.active;
    if (seat) {
      retire(seat);
      if (replacement) {
        peers.delete(seat.id);
        release(world, p);
        fail(seat.id, "Seat reclaimed in another connection.");
      }
    }
    c.player = p;
    c.tick = world.tick;
    p.active = true;
    const secret = token();
    const next = {
      player: p,
      id: c.id,
      until: Infinity,
      secret,
      previous: c.token,
      profileId: seat?.profileId ?? c.profileId,
    };
    seats.set(secret, next);
    if (seat) seats.set(c.token, next);
    c.secret = secret;
    changes();
    const count = [...world.players.values()].filter((p) => p.active).length;
    send(c.id, { type: "welcome", id: p.id, token: secret, count });
    const message = !replacement && warning(count);
    if (message) for (const id of new Set(["host", c.id])) send(id, { type: "warning", message });
  }
  function disconnect(id) {
    const c = peers.get(id);
    peers.delete(id);
    if (!c?.player) return;
    c.player.active = false;
    seats.get(c.secret).until = now() + 60000;
    release(world, c.player);
    changes();
  }
  function action(c, m) {
    if (typeof m.kind !== "string" || m.kind.length > 20) return;
    if (!Number.isSafeInteger(m.id) || m.id <= c.lastAction || c.actions.length >= 30) return;
    c.lastAction = m.id;
    const a = { ...m, validated: null };
    if (a.kind !== "build") {
      c.actions.push(a);
      return;
    }
    const ship = world.ships.get(c.player.frame);
    if (ship.editor !== c.player.id || c.buildAfter > now()) {
      c.actions.push(a);
      return;
    }
    c.buildAfter = now() + 2000;
    validate(a.layout, (parts) => {
      if (peers.get(c.id) === c) c.actions.push({ ...a, validated: parts });
    });
  }
  function receive(id, m) {
    if (!m || typeof m.type !== "string") return;
    const c = peers.get(id);
    if (!c) {
      if (m.type === "hello") hello(id, m);
      return;
    }
    if (m.type === "join") return prepare(c, m);
    if (m.type === "ready") return activate(c);
    if (!c.player) return;
    switch (m.type) {
      case "stored":
        seats.delete(c.token);
        break;
      case "input":
        enqueue(c, m.samples);
        break;
      case "action":
        action(c, m);
        break;
      case "ping":
        if (Number.isFinite(m.sent)) send(id, { type: "pong", sent: m.sent });
        break;
      case "resync":
        if (!(c.nextSync > now())) {
          c.nextSync = now() + 2000;
          baseline(id);
        }
        break;
    }
  }
  function expire() {
    for (const seat of seats.values())
      if (seat.until <= now()) {
        const { player } = seat;
        retire(seat);
        world.players.delete(player.id);
        signatures.delete(-player.id);
        broadcast({ type: "remove", id: player.id, epoch: ++epoch });
      }
  }
  function flush() {
    const cache = poseCache(world);
    for (const [id, c] of peers) {
      if (!c.player) continue;
      const rows = visibleRows(world, c.player, cache, c.ranges);
      for (const packet of packets(world.tick, c.ack, epoch, rows)) send(id, packet);
    }
  }
  function tick() {
    expire();
    const commands = new Map();
    for (const c of peers.values()) {
      if (!c.player) continue;
      const a = c.actions.shift();
      if (a) {
        const ok = act(world, c.player, a);
        const ship = world.ships.get(c.player.frame);
        if (ok && ["build", "repair"].includes(a.kind)) ship.revision++;
        if (a.kind === "build" && ship.editor === c.player.id) ship.editor = null;
        send(c.id, { type: "result", id: a.id, kind: a.kind, ok, tick: world.tick + 1 });
      }
      commands.set(c.player.id, consume(c, world));
    }
    stepWorld(world, commands);
    changes();
    if (world.tick % 3 === 0) flush();
  }
  function stall() {
    for (const c of peers.values()) {
      c.inputs.length = 0;
      c.held = null;
      c.actions.length = 0;
      if (c.player) release(world, c.player);
    }
    broadcast({ type: "stall" });
  }
  return { world, tick, receive, disconnect, stall };
}
