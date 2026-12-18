import assert from "node:assert/strict";
import test from "node:test";
import { lookout } from "../src/hull.js";
import * as sim from "../src/sim.js";
import {
  attach,
  climbLadder,
  createState,
  deckLocal,
  install,
  sanitizeCommand,
  step,
  toggleHelm,
} from "../src/sim.js";
import { islands } from "../src/terrain.js";
import { Vector3 } from "../vendor/three.core.min.js";

// Sprint (Shift) raises the ground run speed from 4.5 to 7 m/s on a deck or an
// island, relative to that surface. It does nothing in the air, on a rope, on
// a ladder or at the helm, and a jump out of a sprint keeps the sprint speed.

function frames(s, n, input = {}) {
  for (let i = 0; i < n; i++) step(s, input);
}

// Horizontal speed relative to the deck over n frames of input.
function deckSpeed(s, n, input) {
  const start = deckLocal(s.ship, s.player.pos);
  frames(s, n, input);
  const end = deckLocal(s.ship, s.player.pos);
  return Math.hypot(end.x - start.x, end.z - start.z) / (n * sim.DT);
}

function onDeck() {
  const s = createState();
  frames(s, 30);
  assert.ok(s.player.grounded && !s.player.onIsland, "standing on deck");
  return s;
}

const pose = (s) => JSON.stringify([s.player, s.ship.pos, s.ship.vel]);

test("sanitizeCommand accepts only literal true for sprint", () => {
  for (const value of [1, "true", {}, [], undefined, null, false]) {
    assert.equal(sanitizeCommand({ sprint: value }).sprint, false, String(value));
  }
  assert.equal(sanitizeCommand({ sprint: true }).sprint, true);
});

test("the run and sprint speeds are named constants", () => {
  assert.equal(sim.RUN_SPEED, 4.5);
  assert.equal(sim.SPRINT_SPEED, 7);
});

test("sprinting on deck runs at the sprint speed relative to the deck", () => {
  const walk = onDeck();
  frames(walk, 15, { x: 1 });
  const sprint = onDeck();
  frames(sprint, 15, { x: 1, sprint: true });
  assert.ok(Math.abs(deckSpeed(walk, 10, { x: 1 }) - 4.5) < 0.05);
  assert.ok(Math.abs(deckSpeed(sprint, 10, { x: 1, sprint: true }) - 7) < 0.05);
  assert.ok(sprint.player.grounded, "still on deck");
});

test("sprinting on a moving ship is relative to the deck", () => {
  const s = onDeck();
  s.ship.vel.x = 5;
  frames(s, 15, { x: 1, sprint: true });
  assert.ok(s.ship.vel.x > 3, "the ship is still moving");
  assert.ok(Math.abs(deckSpeed(s, 10, { x: 1, sprint: true }) - 7) < 0.05);
  assert.ok(s.player.grounded && !s.player.onIsland);
});

test("sprinting on an island runs at the sprint speed", () => {
  const { x, y, z } = islands[0];
  const s = createState();
  const p = s.player;
  p.pos.set(x, y + 1, z);
  p.grounded = false;
  frames(s, 90);
  assert.ok(p.onIsland, "standing on the island");
  frames(s, 15, { x: 1, sprint: true });
  const before = p.pos.clone();
  frames(s, 10, { x: 1, sprint: true });
  const speed = Math.hypot(p.pos.x - before.x, p.pos.z - before.z) / (10 * sim.DT);
  assert.ok(p.onIsland, "still on the island");
  assert.ok(Math.abs(speed - 7) < 0.05, `${speed}`);
});

test("a jump out of a sprint keeps the sprint speed", () => {
  const s = onDeck();
  frames(s, 15, { x: 1, sprint: true });
  step(s, { x: 1, sprint: true, jump: true });
  assert.ok(!s.player.grounded);
  assert.ok(Math.hypot(s.player.run.x, s.player.run.z) > 6.9);
});

test("sprint changes nothing in the air, on a rope, on a ladder or at the helm", () => {
  const cases = {
    air(s) {
      s.player.grounded = false;
      s.player.pos.set(300, 200, 300);
    },
    rope(s) {
      s.player.grounded = false;
      s.player.pos.set(300, 200, 300);
      attach(s, { fixed: new Vector3(300, 208, 300) });
    },
    helm(s) {
      toggleHelm(s);
    },
    ladder(s) {
      install(s, lookout(), true);
      s.player.pos.set(2, 0, 1);
      climbLadder(s);
      assert.ok(s.player.climb, "on the ladder");
    },
  };
  for (const [name, setup] of Object.entries(cases)) {
    const a = createState();
    const b = createState();
    setup(a);
    setup(b);
    frames(a, 60, { x: 1, z: -1 });
    frames(b, 60, { x: 1, z: -1, sprint: true });
    assert.equal(pose(b), pose(a), name);
  }
});

test("sprint is deterministic, and false matches leaving it out", () => {
  const a = onDeck();
  const b = onDeck();
  const c = onDeck();
  const d = onDeck();
  for (let i = 0; i < 120; i++) {
    const x = Math.sin(i / 9);
    step(a, { x, sprint: i % 40 < 20 });
    step(b, { x, sprint: i % 40 < 20 });
    step(c, { x, sprint: false });
    step(d, { x });
  }
  assert.equal(pose(b), pose(a));
  assert.equal(pose(d), pose(c));
});

test("sprint held at the helm of a moored ship never casts off", () => {
  for (const command of [
    { sprint: true },
    { sprint: true, steer: 1 },
    { sprint: true, x: 1, z: -1 },
  ]) {
    const s = createState();
    assert.equal(sim.moor(s), true);
    toggleHelm(s);
    assert.equal(s.piloting, true);
    const berth = s.ship.pos.clone();
    for (let i = 0; i < 300; i++) step(s, command);
    assert.notEqual(s.ship.moored, null, `${JSON.stringify(command)} cast off`);
    assert.ok(s.ship.pos.distanceTo(berth) < 1e-9);
    assert.equal(s.ship.castOffArmed, true);
    // Still armed, so the first thrust casts off as usual.
    step(s, { ...command, thrust: 1 });
    assert.equal(s.ship.moored, null);
  }
});
