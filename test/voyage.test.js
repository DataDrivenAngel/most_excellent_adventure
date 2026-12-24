import assert from "node:assert/strict";
import test from "node:test";
import { assemble, blueprint } from "../src/blueprint.js";
import { cell, lookout } from "../src/hull.js";
import { act, readInput } from "../src/net/commands.js";
import { delay, sample, timeline } from "../src/net/playout.js";
import { prediction } from "../src/net/prediction.js";
import { packets, unpack, VERSION } from "../src/net/protocol.js";
import { session } from "../src/net/session.js";
import {
  applyPlayer,
  applyShip,
  playerRow,
  restore,
  shipRow,
  snapshot,
} from "../src/net/snapshot.js";
import { contactCorrection } from "../src/ship-contact.js";
import { attach, climbLadder, deckLocal, install, unmoor } from "../src/sim.js";
import { addPlayer, createWorld, stepWorld, view } from "../src/world.js";
import { Vector3 } from "../vendor/three.core.min.js";

function run(w, n, commands) {
  for (let i = 0; i < n; i++) stepWorld(w, commands);
}
function fixture() {
  const messages = [];
  let now = 0;
  const s = session(
    (id, m) => messages.push({ id, m }),
    (layout, done) => {
      try {
        done(assemble(layout));
      } catch {
        done(null);
      }
    },
    () => now,
  );
  function connect(id, crew = 1, token) {
    s.receive(id, { type: "hello", version: VERSION });
    s.receive(id, { type: "join", crew, name: id, token });
  }
  function join(id, crew, token) {
    connect(id, crew, token);
    s.receive(id, { type: "ready" });
    return messages.findLast((r) => r.id === id && r.m.type === "welcome")?.m;
  }
  const host = join("host", 0);
  return {
    ...s,
    host,
    join,
    connect,
    messages,
    advance: (ms) => {
      now += ms;
    },
  };
}

test("activation count includes host, ignores handshakes and duplicate ready, and warns above eight without a cap", () => {
  const s = fixture();
  for (let i = 2; i <= 7; i++) s.join(`p${i}`);
  s.connect("abandoned");
  s.connect("eight");
  s.connect("nine");
  for (const id of ["eight", "nine", "nine"]) s.receive(id, { type: "ready" });
  const warnings = () => s.messages.filter((r) => r.m.type === "warning").map((r) => r.id);
  assert.deepEqual(warnings(), ["host", "nine"]);
  for (let i = 10; i <= 65; i++) s.join(`p${i}`);
  assert.equal(s.world.players.size, 65);
  assert.equal(warnings().length, 114);
  assert.equal(warnings().at(-1), "p65");
});

test("reclaim rotates credentials and releases helm without duplicating a crew or player", () => {
  const s = fixture();
  const guest = s.join("g");
  s.receive("g", { type: "action", id: 1, kind: "take", ship: 1 });
  s.tick();
  const ship = s.world.ships.get(1);
  assert.equal(ship.pilot, guest.id);
  const replacement = s.join("r", 0, guest.token);
  s.receive("r", { type: "stored" });
  assert.equal(ship.pilot, null);
  assert.equal(replacement.id, guest.id);
  assert.notEqual(replacement.token, guest.token);
  s.disconnect("g");
  assert.equal(s.world.players.get(guest.id).active, true);
  assert.equal(s.join("old", 0, guest.token), undefined);
  s.disconnect("r");
  s.advance(60001);
  s.tick();
  assert.equal(s.world.players.size, 1);
  assert.equal(s.world.ships.size, 1);
  assert.equal(s.join("late", 1, replacement.token), undefined);
  assert.ok(!JSON.stringify(snapshot(s.world)).includes(s.host.token));
});

test("above eight, a live connection replacement is silent and returning after loss warns once", () => {
  const s = fixture();
  for (let i = 0; i < 7; i++) s.join(String(i));
  const a = s.join("a"),
    b = s.join("b", 1, a.token);
  s.disconnect("b");
  s.join("c", 1, b.token);
  assert.deepEqual(
    s.messages.filter((r) => r.m.type === "warning").map((r) => r.id),
    ["host", "a", "host", "c"],
  );
});

test("multiple passengers never multiply flight, time or damage", () => {
  const w = createWorld(),
    pilot = addPlayer(w, "p");
  act(w, pilot, { kind: "take", ship: 1 });
  const solo = restore(snapshot(w));
  const passenger = addPlayer(w, "q", 1);
  const before = deckLocal(w.ships.get(1), passenger.pos);
  const commands = new Map([[pilot.id, { thrust: 0.4, steer: 0.2 }]]);
  run(w, 3600, commands);
  run(solo, 3600, commands);
  assert.deepEqual(w.ships, solo.ships);
  assert.equal(w.time, solo.time);
  assert.ok(deckLocal(w.ships.get(1), passenger.pos).distanceTo(before) < 0.001);
});

test("two helms operate independently, crew stays the same after boarding, and a guest cannot steal a helm", () => {
  const w = createWorld(),
    a = addPlayer(w, "a"),
    b = addPlayer(w, "b"),
    c = addPlayer(w, "c", 1);
  assert.ok(act(w, a, { kind: "take", ship: 1 }));
  assert.ok(!act(w, c, { kind: "take", ship: 1 }));
  assert.ok(act(w, b, { kind: "take", ship: 2 }));
  c.grounded = false;
  c.pos.copy(w.ships.get(2).pos);
  c.pos.y += 0.01;
  c.vel.y = -2;
  run(
    w,
    2,
    new Map([
      [a.id, { thrust: 1 }],
      [b.id, { steer: -1 }],
    ]),
  );
  assert.equal(c.frame, 2);
  assert.equal(c.crew, 1);
  assert.ok(!act(w, c, { kind: "release", ship: 2 }));
  assert.equal(w.ships.get(2).pilot, b.id);
  assert.ok(w.ships.get(1).drive > 0);
});

test("one tick consumes one helm input, ignores repeated actions and expires idle control", () => {
  const s = fixture();
  const a = { type: "action", id: 1, kind: "take", ship: 1 };
  s.receive("host", a);
  s.receive("host", { ...a, kind: "release" });
  const samples = [1, 2].map((seq) => ({ seq, thrust: 1, generation: 1 }));
  s.receive("host", { type: "input", samples });
  s.receive("host", { type: "input", samples });
  for (let i = 0; i < 3; i++) s.tick();
  assert.equal(s.world.ships.get(1).pilot, 1);
  assert.equal(unpack(s.messages.at(-1).m).ack, 2);
  for (let i = 0; i < 120; i++) s.tick();
  assert.equal(s.world.ships.get(1).pilot, null);
  assert.equal(readInput({ seq: 1, x: NaN }), null);
  assert.equal(readInput({ seq: 1, thrust: 88 }).thrust, 1);
});

test("snapshot restores moving vectors, rope and live ladder identity", () => {
  const w = createWorld(),
    p = addPlayer(w, "a"),
    q = addPlayer(w, "b", 1);
  const state = view(w, p);
  install(state, lookout(), true);
  p.pos.set(2, 0, 1);
  climbLadder(state);
  attach(view(w, q), { fixed: { x: 1, y: 7, z: 2 } });
  run(w, 10);
  assert.ok(p.climb && q.rope);
  const copy = restore(JSON.parse(JSON.stringify(snapshot(w))));
  for (const world of [w, copy]) {
    world.ships.get(1).parts[cell(2, 1, 2)].health = 0;
    run(world, 1);
    assert.equal(world.players.get(1).climb, null);
    run(world, 600);
  }
  assert.deepEqual(snapshot(copy), snapshot(w));
});

test("ship collision has a single contact episode, with damage on each ship", () => {
  const w = createWorld(),
    a = addPlayer(w, "a"),
    b = addPlayer(w, "b");
  const first = view(w, a),
    second = view(w, b);
  unmoor(first);
  second.ship.pos.set(0, 0, 5);
  first.ship.vel.z = 6;
  second.ship.vel.z = -6;
  for (let i = 0; i < 20 && !w.contacts.size; i++) stepWorld(w);
  assert.equal(w.contacts.size, 1);
  assert.ok(first.ship.impact && second.ship.impact);
});

test("host resolves hooks, refuses injected points and inherited repair keys", () => {
  const w = createWorld(),
    p = addPlayer(w, "p");
  assert.ok(!act(w, p, { kind: "hook", target: 1, revision: 0, fixed: { x: 0, y: 0, z: 0 } }));
  assert.ok(!act(w, p, { kind: "repair", ship: 1, part: "__proto__" }));
  assert.ok(act(w, p, { kind: "hook", target: 1, revision: 0, ring: 0 }));
  assert.ok(p.rope);
  assert.ok(act(w, p, { kind: "drop" }));
  assert.equal(p.rope, null);
});

test("a single moored editor can submit a validated revision and retain damage", () => {
  const s = fixture();
  s.join("g");
  for (const id of ["host", "g"]) s.receive(id, { type: "action", id: 1, kind: "edit", ship: 1 });
  s.tick();
  const ship = s.world.ships.get(1);
  assert.equal(ship.editor, 1);
  ship.parts.hull.health = 47;
  const edit = {
    type: "action",
    kind: "build",
    id: 2,
    ship: 1,
    revision: 0,
    layout: blueprint(ship.parts),
  };
  s.receive("host", edit);
  s.tick();
  assert.equal(ship.revision, 1);
  assert.equal(ship.parts.hull.health, 47);
  s.receive("host", { type: "action", kind: "edit", id: 3, ship: 1 });
  s.tick();
  s.advance(2100);
  s.receive("host", { ...edit, id: 4 });
  s.tick();
  assert.equal(ship.revision, 1);
});

test("absolute packets split between entities and grounded motion follows the rendered deck", () => {
  const w = createWorld(),
    p = addPlayer(w, "p"),
    s = w.ships.get(1);
  const rows = [shipRow(s), playerRow(p, s)];
  for (let i = 0; i < 64; i++) rows.push(playerRow(addPlayer(w, "q", 1), s));
  const frames = [...packets(12, 8, 1, rows)];
  assert.ok(frames.length > 1 && frames.every((f) => f.byteLength <= 1024));
  const output = frames.flatMap((f) => unpack(f).rows);
  assert.equal(output.length, rows.length);
  const before = deckLocal(s, p.pos);
  s.yaw = 1;
  s.pos.x = 20;
  applyPlayer(p, s, output[1]);
  assert.ok(deckLocal(s, p.pos).distanceTo(before) < 0.00001);
  assert.equal(unpack(new ArrayBuffer(9)), undefined);
});

test("jitter raises playout delay, old frames cannot rewind motion, starvation stops after six ticks", () => {
  const t = timeline();
  const w = createWorld();
  addPlayer(w, "a");
  const s = w.ships.get(1);
  s.vel.x = 1;
  for (const tick of [3, 9, 6]) {
    s.pos.x = tick / 60;
    t.push({ tick, rows: [shipRow(s)] }, tick * 17);
  }
  assert.ok(delay([50, 50, 50, 99]) > delay([50, 50, 50, 50]));
  assert.equal(t.rows.get(1).length, 2);
  assert.ok(Math.abs(sample(t.rows.get(1), 6)[2] - 0.1) < 0.0001);
  assert.equal(sample(t.rows.get(1), 1000)[2], 0.25);
});

test("predicted jump is immediate and unacknowledged commands replay without mutating authority", () => {
  const w = createWorld(),
    p = addPlayer(w, "a"),
    base = view(w, p),
    client = prediction();
  client.confirm(base, 0);
  client.input({ seq: 1, jump: true });
  const height = client.state.player.pos.y;
  assert.ok(height > 0);
  client.confirm(base, 0);
  assert.equal(client.state.player.pos.y, height);
  assert.equal(p.pos.y, 0);
});

test("150 ms RTT with jitter, reordered samples and loss preserves the turning deck and converges", () => {
  const w = createWorld(),
    pilot = addPlayer(w, "p"),
    guest = addPlayer(w, "g", 1);
  act(w, pilot, { kind: "take", ship: 1 });
  const here = view(w, guest),
    before = deckLocal(here.ship, guest.pos);
  const client = prediction(),
    clock = timeline(),
    network = [];
  let latest = 0;
  for (let tick = 1; tick <= 600; tick++) {
    stepWorld(w, new Map([[pilot.id, { thrust: 0.3, steer: 0.4 }]]));
    if (tick % 3 === 0 && tick % 99 !== 0) {
      const latency = 75 + 30 * Math.sin(tick * 4);
      const payload = [
        ...packets(tick, tick - 5, 1, [shipRow(here.ship), playerRow(guest, here.ship)]),
      ][0];
      network.push({ due: tick + latency * 0.06, payload });
    }
    for (const packet of network) {
      if (packet.due > tick || packet.sent) continue;
      packet.sent = true;
      const m = unpack(packet.payload);
      clock.push(m, (tick * 1000) / 60);
      if (m.tick <= latest) continue;
      latest = m.tick;
      const state = view(restore(snapshot(w)), {
        ...guest,
        pos: guest.pos.clone(),
        vel: guest.vel.clone(),
        run: guest.run.clone(),
      });
      applyShip(state.ship, m.rows[0]);
      applyPlayer(state.player, state.ship, m.rows[1]);
      client.confirm(state, m.ack, m.tick);
    }
    client.input({ seq: tick });
    if (!client.state) continue;
    const drawn = client.render(here.ship);
    assert.ok(deckLocal(drawn.ship, drawn.player.pos).distanceTo(before) < 0.01);
  }
  assert.ok(latest > 580);
});

test("a hook responds locally and rejected predictions clear on authoritative correction", () => {
  const w = createWorld(),
    p = addPlayer(w, "q"),
    base = view(w, p),
    client = prediction();
  client.confirm(base, 0, 1);
  client.anticipate({ id: 1, kind: "hook", ship: 1, target: 1, ring: 0, revision: 0 });
  assert.ok(client.state.player.rope);
  assert.equal(p.rope, null);
  client.result({ id: 1, tick: 2, ok: false });
  client.confirm(base, 0, 2);
  assert.equal(client.state.player.rope, null);
});

test("lost welcome keeps only the last presented token until storage acknowledgement", () => {
  const s = fixture();
  const guest = s.join("first");
  s.disconnect("first");
  const lost = s.join("lost", 0, guest.token);
  s.disconnect("lost");
  s.advance(59000);
  const retry = s.join("retry", 0, guest.token);
  assert.equal(retry.id, guest.id);
  assert.equal(s.join("obsolete", 0, lost.token), undefined);
  s.receive("retry", { type: "stored" });
  assert.equal(s.join("stale", 0, guest.token), undefined);
  assert.equal(s.join("new", 0, retry.token).id, guest.id);
  assert.equal(s.world.players.size, 2);
});

test("separating spheres correct only remaining penetration and crossings stop at entry", () => {
  const sweep = (from, to) => contactCorrection(new Vector3(from, 0, 0), new Vector3(to, 0, 0), 2);
  assert.ok(Math.abs(sweep(1.5, 1.9).depth - 0.1) < 1e-10);
  assert.equal(sweep(1.5, 2.1), null);
  const hit = sweep(3, -3);
  assert.equal(hit.normal.x, 1);
  assert.equal(hit.depth, 5);
});

test("stall discards outstanding hooks and input replay", () => {
  const w = createWorld(),
    p = addPlayer(w, "q"),
    base = view(w, p),
    client = prediction();
  client.confirm(base, 0, 1);
  client.anticipate({ id: 1, kind: "hook", ship: 1, target: 1, ring: 0, revision: 0 });
  assert.ok(client.state.player.rope);
  client.input({ seq: 1, jump: true });
  client.stall();
  client.confirm(base, 0, 2);
  assert.equal(client.state.player.rope, null);
  assert.equal(client.state.player.grounded, true);
  assert.deepEqual(client.state.player.pos, p.pos);
});
