import assert from "node:assert/strict";
import test from "node:test";
import { cell, example, lookout, piece, pieces } from "../src/hull.js";
import { attach, climbLadder, createState, DT, install, step, toggleHelm } from "../src/sim.js";
import { restore, SNAPSHOT_VERSION, snapshot } from "../src/snapshot.js";
import { Vector3 } from "../vendor/three.core.min.js";

const wire = (state) => JSON.stringify(snapshot(state));
const copy = (state) => restore(JSON.parse(wire(state)));

// Run `ticks` steps of a scripted session on `state`, starting at script tick `from`.
// The script performs any action for tick `i` and returns that tick's input.
function run(state, script, from, ticks) {
  for (let i = from; i < from + ticks; i++) step(state, script(state, i) ?? {});
}

// Split a session at `split`: send the state through JSON, then step the original
// and the copy with the same script and require identical snapshots every tick.
function assertReplays({ setup, script, split, after, expect }) {
  const a = setup();
  run(a, script, 0, split);
  assert.ok(expect(a), "the split point exercises the intended state");
  const b = copy(a);
  for (let i = split; i < split + after; i++) {
    step(a, script(a, i) ?? {});
    step(b, script(b, i) ?? {});
    assert.equal(wire(b), wire(a), `diverged at tick ${i + 1}`);
  }
}

test("the tick counts fixed steps alongside the existing time sum", () => {
  const s = createState();
  assert.equal(s.tick, 0);
  let time = 0;
  for (let i = 0; i < 90; i++) {
    step(s, { x: 1 });
    time += DT;
  }
  assert.equal(s.tick, 90);
  assert.equal(s.time, time);
});

test("a snapshot is plain data that survives JSON and restores to the same snapshot", () => {
  const s = createState();
  install(s, lookout(), true);
  s.ship.vel.set(3, 0, 0);
  s.ship.turn = 0.4;
  s.player.pos.set(2, 0, 1);
  climbLadder(s);
  run(s, () => ({}), 0, 20);
  const data = snapshot(s);
  assert.deepEqual(JSON.parse(JSON.stringify(data)), data);
  assert.equal(data.version, SNAPSHOT_VERSION);
  assert.equal(typeof data.player.climb.part, "string");
  assert.equal(wire(restore(data)), JSON.stringify(data));
});

test("snapshots and restored states share no objects with their source", () => {
  const s = createState();
  attach(s);
  const data = snapshot(s);
  const before = JSON.stringify(data);
  s.ship.pos.x += 5;
  s.ship.parts.hull.health = 10;
  s.player.rope.length = 2;
  assert.equal(JSON.stringify(data), before);
  const r = restore(data);
  r.ship.parts.mast.health = 3;
  r.player.pos.y = 40;
  assert.equal(JSON.stringify(data), before);
});

test("a copy taken mid-swing on a hook replays identically", () => {
  assertReplays({
    setup: createState,
    script: (s, i) => {
      if (i === 30) attach(s);
      if (i < 30) return { z: 1 };
      return { x: i % 40 < 20 ? 1 : -1, reel: i % 50 < 10 ? -1 : 0 };
    },
    split: 55,
    after: 200,
    expect: (s) => s.player.rope && typeof s.player.rope.index === "number",
  });
});

test("a copy taken at the helm during an island impact replays identically", () => {
  assertReplays({
    setup: () => {
      const s = createState();
      s.ship.pos.set(1, -1, 0);
      s.ship.altitude = -1;
      s.ship.yaw = -Math.PI / 2;
      toggleHelm(s);
      return s;
    },
    script: (_, i) => (i < 130 ? { thrust: 1, steer: 0.3 } : { thrust: -1, lift: 0.5 }),
    split: 118,
    after: 120,
    expect: (s) => s.piloting && s.ship.impact !== null,
  });
});

test("a copy taken halfway up a ladder on a moving ship replays identically", () => {
  assertReplays({
    setup: () => {
      const s = createState();
      install(s, lookout(), true);
      s.player.pos.set(2, 0, 1);
      s.ship.vel.x = 3;
      s.ship.turn = 0.4;
      return s;
    },
    script: (s, i) => {
      if (i === 0 || i === 67) climbLadder(s);
      return i > 140 ? { x: 1 } : {};
    },
    split: 30,
    after: 160,
    expect: (s) => s.player.climb && s.player.climb.progress > 0,
  });
});

test("copies with fixed and part-mounted anchors replay identically", () => {
  assertReplays({
    setup: () => {
      const s = createState();
      s.player.grounded = false;
      s.player.pos.set(0, 0, -10);
      attach(s, { fixed: new Vector3(0, 10, -10) });
      return s;
    },
    script: (_, i) => ({ x: i < 40 ? 1 : -1 }),
    split: 25,
    after: 90,
    expect: (s) => s.player.rope?.index.fixed,
  });
  assertReplays({
    setup: () => {
      const s = createState();
      install(s, example(false), true);
      const [part] = pieces(s.ship.parts).find(([, p]) => p.type === "tile");
      s.player.grounded = false;
      s.player.pos.y += 3;
      attach(s, { local: new Vector3(0.2, 0.1, 0), part });
      return s;
    },
    script: (_, i) => ({ x: 1, reel: i < 30 ? -1 : 1 }),
    split: 20,
    after: 120,
    expect: (s) => typeof s.player.rope?.index.part === "string",
  });
});

test("a copy sailing in wind with lift pods and a loaded crate replays identically", () => {
  assertReplays({
    setup: () => {
      const s = createState();
      const parts = example(true);
      parts[cell(1, 2)] = piece("lift", 1, 2);
      const crate = piece("crate", -1, 2);
      crate.contents = [{ item: "ore", qty: 4 }];
      parts[cell(-1, 2)] = crate;
      install(s, parts, true);
      s.ship.wind.set(6, 0, 2);
      toggleHelm(s);
      return s;
    },
    script: (_, i) => ({ thrust: i < 60 ? 0.5 : 0, steer: 0.3, lift: i < 90 ? 1 : -1 }),
    split: 70,
    after: 150,
    expect: (s) => s.ship.wind.x === 6 && s.ship.parts[cell(-1, 2)].contents.length === 1,
  });
});

test("a copy with a trimmed, reefed sail replays identically, moored and unmoored", () => {
  assertReplays({
    setup: () => {
      const s = createState();
      s.ship.wind.set(5, 0, -3);
      s.ship.sailTrim = 0.6;
      s.ship.reef = 0.5;
      toggleHelm(s);
      return s;
    },
    script: (_, i) => ({ thrust: i < 40 ? 0.4 : 0, steer: 0.2 }),
    split: 50,
    after: 120,
    expect: (s) => s.ship.sailTrim === 0.6 && s.ship.reef === 0.5,
  });
  const moored = createState();
  moored.ship.moored = { x: 1, y: 2, z: 3 };
  const copy = restore(JSON.parse(JSON.stringify(snapshot(moored))));
  assert.deepEqual(copy.ship.moored, { x: 1, y: 2, z: 3 });
  copy.ship.moored.x = 9;
  assert.equal(moored.ship.moored.x, 1);
  assert.equal(restore(snapshot(createState())).ship.moored, null);
});

test("a copy taken mid ledge climb replays identically", () => {
  assertReplays({
    setup: () => {
      const s = createState();
      s.player.grounded = false;
      s.player.pos.set(0, -0.6, 2);
      return s;
    },
    script: (s, i) => {
      if (i === 0) step(s, {}, [{ type: "climb" }]);
      return {};
    },
    split: 20,
    after: 90,
    expect: (s) => s.player.climb?.ledge === true && s.player.climb.progress > 0,
  });
});

test("a copy taken after a section breaks away replays its debris identically", () => {
  assertReplays({
    setup: () => {
      const s = createState();
      install(s, example(false), true);
      const [id] = pieces(s.ship.parts).find(([, p]) => p.type === "tile");
      s.ship.parts[id].health = 0;
      toggleHelm(s);
      return s;
    },
    script: () => ({ thrust: 0.8, steer: 0.3 }),
    split: 30,
    after: 90,
    expect: (s) => s.ship.debris.length === 1,
  });
  const s = createState();
  s.ship.debris.push({
    type: "tile",
    pos: new Vector3(1, 2, 3),
    vel: new Vector3(0, -1, 0),
    t: 0.5,
  });
  const data = snapshot(s);
  s.ship.debris[0].pos.x = 9;
  assert.deepEqual(data.ship.debris[0].pos, [1, 2, 3]);
  assert.equal(restore(data).ship.debris[0].pos.x, 1);
});

test("crate contents in a snapshot are copies, not the live arrays", () => {
  const s = createState();
  const crate = piece("crate", 0, 2);
  crate.contents = [{ item: "ore", qty: 1 }];
  s.ship.parts[cell(0, 2)] = crate;
  const data = snapshot(s);
  crate.contents[0].qty = 9;
  crate.contents.push({ item: "timber", qty: 1 });
  assert.deepEqual(data.ship.parts[cell(0, 2)].contents, [{ item: "ore", qty: 1 }]);
  const r = restore(data);
  r.ship.parts[cell(0, 2)].contents[0].qty = 5;
  assert.equal(data.ship.parts[cell(0, 2)].contents[0].qty, 1);
});

test("restore rejects an unknown version and a climb on a missing ladder", () => {
  const s = createState();
  install(s, lookout(), true);
  s.player.pos.set(2, 0, 1);
  climbLadder(s);
  const data = snapshot(s);
  assert.throws(() => restore({ ...data, version: 2 }), /version/);
  delete data.ship.parts[data.player.climb.part];
  assert.throws(() => restore(data), /ladder/);
});
