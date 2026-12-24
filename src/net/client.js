import { createWorld, view } from "../world.js";
import { sample, timeline } from "./playout.js";
import { prediction } from "./prediction.js";
import { unpack, VERSION } from "./protocol.js";
import { applyPlayer, applyShip, revivePlayer, reviveShip } from "./snapshot.js";
import { transport } from "./transport.js";

function replica() {
  const w = createWorld(),
    clock = timeline(),
    local = prediction();
  let epoch = 0,
    last = -1,
    id = 0,
    at = 0;
  const pending = [];
  function motion(m, now) {
    if (!id || !m || m.epoch < epoch) return;
    if (m.epoch > epoch) {
      if (pending.length < 120) pending.push(m);
      return;
    }
    clock.push(m, now);
    if (m.tick <= last || m.rows[1]?.[0] !== -id) return;
    const p = w.players.get(id);
    if (!p || m.rows[0][0] !== p.frame) return;
    last = m.tick;
    at = now;
    const state = view(w, p);
    applyShip(state.ship, m.rows[0]);
    applyPlayer(p, state.ship, m.rows[1]);
    state.time = last / 60;
    local.confirm(state, m.ack, m.tick);
  }
  function control(m) {
    if (m.type === "begin") {
      w.players.clear();
      w.ships.clear();
      clock.rows.clear();
      pending.length = 0;
    }
    if (m.type === "welcome") {
      id = m.id;
      const p = w.players.get(id);
      if (p) local.confirm(view(w, p), 0, 0);
    }
    if (m.type === "remove") {
      w.players.delete(m.id);
      clock.rows.delete(-m.id);
    }
    if (m.type === "ship") {
      w.ships.set(m.ship.id, reviveShip(m.ship));
      clock.rows.delete(m.ship.id);
    }
    if (m.type === "player") {
      w.players.set(m.player.id, revivePlayer(m.player, w.ships.get(m.player.frame)));
      clock.rows.delete(-m.player.id);
    }
    if (m.epoch !== undefined) {
      epoch = m.epoch;
      for (const packet of pending.splice(0)) motion(packet, performance.now());
    }
  }
  function render(now) {
    if (!id || !local.state || !w.ships.has(local.state.ship.id)) return;
    const t = clock.cursor(now);
    w.time = t / 60;
    for (const s of w.ships.values()) {
      const row = sample(clock.rows.get(s.id), t);
      if (row && row[1] === s.revision) applyShip(s, row);
    }
    const state = local.render(w.ships.get(local.state.ship.id));
    for (const p of w.players.values()) {
      if (p.id === id) continue;
      const list = clock.rows.get(-p.id);
      const row = sample(list, t);
      p.visible = !!row && row[1] === p.frame && t - list.at(-1).tick < 60;
      if (p.visible)
        applyPlayer(p, p.frame === state.ship.id ? state.ship : w.ships.get(p.frame), row);
    }
    return state;
  }
  return {
    w,
    clock,
    local,
    control,
    render,
    motion,
    get at() {
      return at;
    },
  };
}

export function client(options) {
  const { status, roster, choose, ended, ready, result } = options;
  let model = replica(),
    seq = 0,
    actionId = 0,
    room,
    me,
    token,
    active = false;
  const recent = [];
  let bytes = 0,
    rtt = 0,
    perf = {},
    lastSync = 0;
  const wire = transport({ ...options, opened, receive, ended: exit });
  function storage(value) {
    try {
      const key = `skylark:${room}:${options.storageSlot ?? ""}`;
      if (value) sessionStorage.setItem(key, value);
      else if (value === null) sessionStorage.removeItem(key);
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  }
  function opened(code) {
    room = code;
    model = replica();
    active = false;
    seq = 0;
    recent.length = 0;
    token = wire.host ? null : (token ?? storage());
    wire.send({ type: "hello", version: VERSION });
  }
  function join(crew) {
    status("Synchronizing…");
    wire.send({ type: "join", name: options.name, profileId: options.profileId, token, crew });
  }
  function receive(m) {
    if (m instanceof ArrayBuffer) return model.motion(unpack(m), performance.now());
    model.control(m);
    switch (m.type) {
      case "crews":
        return wire.host || token ? join(0) : choose(m.ships, join);
      case "sync":
        return wire.send({ type: "ready" });
      case "welcome":
        lastSync = performance.now();
        if (!wire.host) {
          token = m.token;
          if (storage(token) === token) wire.send({ type: "stored" });
        }
        me = m.id;
        active = true;
        ready(room, wire.host);
        break;
      case "error":
        storage(null);
        return exit(m.message);
      case "warning":
        status(m.message);
        break;
      case "result":
        model.local.result(m);
        result(m);
        break;
      case "stall":
        recent.length = 0;
        model.local.stall();
        status("Host resumed. Synchronizing…");
        wire.send({ type: "resync" });
        break;
      case "pong":
        rtt = Math.round(performance.now() - m.sent);
        break;
      case "perf":
        perf = m;
        break;
    }
    if (["welcome", "player", "ship", "remove"].includes(m.type) && active) roster(model.w, me);
  }
  const probe = setInterval(() => {
    if (!active) return;
    const now = performance.now();
    wire.send({ type: "ping", sent: now });
    if (now - model.at > 1000 && now - lastSync > 2000) {
      lastSync = now;
      wire.send({ type: "resync" });
    }
    options.metrics({
      ...wire.stats,
      ...perf,
      kbps: Math.round((wire.stats.bytes - bytes) * 0.008),
      rtt,
      buffer: Math.round(model.clock.buffer),
      error: model.local.error,
    });
    bytes = wire.stats.bytes;
  }, 1000);
  function exit(reason) {
    clearInterval(probe);
    wire.close();
    ended(reason);
  }
  function action(kind, data = {}) {
    const state = model.local.state;
    if (!active || !state) return;
    const command = {
      type: "action",
      id: ++actionId,
      seq,
      kind,
      ship: state.ship.id,
      generation: state.ship.generation,
      ...data,
    };
    wire.send(command);
    model.local.anticipate(command);
  }
  function input(command, yaw) {
    if (!active || !model.local.state || performance.now() - model.at > 1000) return;
    const s = { ...command, yaw, seq: ++seq, generation: model.local.state.ship.generation };
    model.local.input(s);
    recent.push(s);
    if (recent.length > 4) recent.shift();
    if (seq % 2 === 0) wire.send({ type: "input", samples: recent.slice() });
  }
  return {
    input,
    action,
    get world() {
      return model.w;
    },
    render: (now) => model.render(now),
    leave() {
      storage(null);
      exit("Voyage ended.");
    },
  };
}
