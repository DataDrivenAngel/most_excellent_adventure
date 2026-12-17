import assert from "node:assert/strict";
import test from "node:test";
import { cell, example, moduleOf, piece, supported } from "../src/hull.js";
import {
  createState,
  deckLocal,
  install,
  setAltitudeTarget,
  step,
  toggleHelm,
} from "../src/sim.js";
import { dockLanding, docks, groundAt, islands, nearestDock } from "../src/terrain.js";

// Round 10 Step 2: if a custom hull's helm tile breaks away while piloting, the
// pilot leaves the helm and is set down on something solid: the nearest dock's
// island, else a deck square still on the ship. An intact helm is unaffected.
// All runs are deterministic.

const HELM = cell(-2, 0); // the helm tile of example(false)

// A skiff under way with the pilot at the helm.
function piloted(parts = example(false)) {
  const s = createState();
  install(s, parts, true);
  toggleHelm(s);
  for (let i = 0; i < 20; i++) step(s, { thrust: 1 });
  return s;
}

// Break the helm tile and run the tick that detaches it.
function loseHelm(s, id = HELM) {
  s.ship.parts[id].health = 0;
  step(s);
}

const finite = (v) => [v.x, v.y, v.z].every(Number.isFinite);

// Island ground is under the player, they rest on it and every value is finite.
function assertOnIsland(s, label) {
  const { player } = s;
  const ground = groundAt(player.pos.x, player.pos.z);
  assert.notEqual(ground, null, `${label}: no ground under the player at ${player.pos.toArray()}`);
  assert.ok(player.pos.y >= ground - 1e-9, `${label}: y ${player.pos.y} sank below ${ground}`);
  assert.ok(player.grounded && player.onIsland, `${label}: player not standing`);
  assert.ok(finite(player.pos) && finite(player.vel) && finite(player.run), `${label}: not finite`);
}

// Run `fn` with the dock list swapped out, restoring it afterwards.
function withDocks(list, fn) {
  const saved = docks.splice(0, docks.length, ...list);
  try {
    fn();
  } finally {
    docks.splice(0, docks.length, ...saved);
  }
}

test("every dock has a landing on its own island's walkable top", () => {
  for (const dock of docks) {
    const landing = dockLanding(dock);
    assert.ok(landing, `dock ${dock.island} has no landing`);
    assert.equal(groundAt(landing.x, landing.z), landing.y);
    const land = islands[dock.island];
    assert.ok(Math.hypot(landing.x - land.x, landing.z - land.z) < land.r * 1.3);
    // Inside the top: ground a metre away in every direction.
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8;
      assert.notEqual(groundAt(landing.x + Math.cos(a), landing.z + Math.sin(a)), null);
    }
    // Near the dock: no farther than the island's centre.
    const reach = Math.hypot(landing.x - dock.x, landing.z - dock.z);
    assert.ok(reach <= Math.hypot(land.x - dock.x, land.z - dock.z));
    assert.deepEqual(dockLanding(dock), landing); // deterministic
  }
});

test("a dock without a valid island has no landing", () => {
  for (const island of [99, -1, 0.5, "0", undefined, null])
    assert.equal(dockLanding({ x: 1, y: 0, z: 3, r: 4, island }), null);
});

// Every input gives null or a landing on the dock's island, never a throw or
// a hang, whatever the coordinates.
test("a dock with odd coordinates has no landing or a sound one", () => {
  for (const x of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN])
    for (const dock of [
      { x, y: 0, z: 3, r: 4, island: 0 },
      { x: 1, y: 0, z: x, r: 4, island: 0 },
    ])
      assert.equal(dockLanding(dock), null, JSON.stringify([dock.x, dock.z]));
  for (const x of [1e9, -1e9, 1e300, -1e300, Number.MAX_VALUE]) {
    const landing = dockLanding({ x, y: 0, z: 3, r: 4, island: 0 });
    if (landing === null) continue;
    assert.ok([landing.x, landing.y, landing.z].every(Number.isFinite), `${x}: not finite`);
    assert.equal(groundAt(landing.x, landing.z), landing.y, `${x}: off the island`);
  }
  for (const dock of [null, undefined, {}, { island: 0 }, { x: "1", z: "3", island: 0 }])
    assert.equal(dockLanding(dock), null, JSON.stringify(dock));
});

test("losing the helm sets the pilot down on the nearest dock's island", () => {
  const s = piloted();
  const landing = dockLanding(nearestDock(s.ship.pos.x, s.ship.pos.z));
  loseHelm(s);
  const { player } = s;
  assert.ok(!moduleOf(s.ship.parts, "helm"));
  assert.equal(s.piloting, false);
  assert.deepEqual(player.pos.toArray(), [landing.x, landing.y, landing.z]);
  assert.deepEqual(player.vel.toArray(), [0, 0, 0]);
  assert.deepEqual(player.run.toArray(), [0, 0, 0]);
  assert.equal(player.rope, null);
  assert.equal(player.climb, null);
  assertOnIsland(s, "recovery tick");
  step(s); // the very next tick treats them as standing
  assertOnIsland(s, "next tick");
  assert.deepEqual(player.pos.toArray(), [landing.x, landing.y, landing.z]);
});

test("after losing the helm the pilot stays supported for ten seconds", () => {
  const s = piloted();
  loseHelm(s);
  for (let tick = 0; tick < 600; tick++) {
    step(s);
    const { pos } = s.player;
    const ground = groundAt(pos.x, pos.z);
    assert.notEqual(ground, null, `tick ${tick}: no ground under the player at ${pos.toArray()}`);
    assert.ok(pos.y >= ground - 1e-9, `tick ${tick}: player at y ${pos.y} sank below ${ground}`);
    assert.ok(s.player.grounded && s.player.onIsland, `tick ${tick}: player not standing`);
  }
});

// The ship carries on without its pilot. Whatever it does, the recovered
// player stays standing on the island.
test("the recovered pilot stays put while the ship flies off, banks or collides", () => {
  const scenarios = {
    "flies away": (ship) => {
      ship.vel.set(14, 2, -9);
      ship.drive = 1;
    },
    banks: (ship) => {
      ship.bank = 0.6;
      ship.rollRate = 3;
      ship.turn = 2;
    },
    // Drive the hull into the practice island beside the landing.
    collides: (ship) => {
      ship.pos.set(1, 0, 4);
      ship.vel.set(0, 0, 9);
    },
  };
  for (const [name, setup] of Object.entries(scenarios)) {
    const s = piloted();
    loseHelm(s);
    const rest = s.player.pos.clone();
    setup(s.ship);
    let struck = false;
    for (let tick = 0; tick < 600; tick++) {
      step(s);
      struck ||= s.ship.impact !== null;
      assertOnIsland(s, `${name}, tick ${tick}`);
    }
    assert.ok(s.player.pos.distanceTo(rest) < 1e-9, `${name}: idle player moved`);
    if (name === "collides") assert.ok(struck, "the ship never hit the island");
  }
});

test("the recovered player can walk and stays on the island", () => {
  const s = piloted();
  loseHelm(s);
  const land = islands[0];
  const start = s.player.pos.clone();
  // Walk toward the island's centre for half a second.
  const dx = land.x - start.x;
  const dz = land.z - start.z;
  const len = Math.hypot(dx, dz);
  for (let tick = 0; tick < 30; tick++) {
    step(s, { x: dx / len, z: dz / len });
    assertOnIsland(s, `walk tick ${tick}`);
  }
  assert.ok(s.player.pos.distanceTo(start) > 1, "walking did not move the player");
  // Pace back and forth for ten seconds; the player never leaves the top.
  for (let tick = 0; tick < 600; tick++) {
    const sign = Math.floor(tick / 15) % 2 ? 1 : -1;
    step(s, { x: (sign * dx) / len, z: (sign * dz) / len });
    const ground = groundAt(s.player.pos.x, s.player.pos.z);
    assert.notEqual(ground, null, `pace tick ${tick}: walked off`);
    assert.ok(s.player.pos.y >= ground - 1e-9, `pace tick ${tick}: sank below ground`);
    assert.ok(finite(s.player.pos) && finite(s.player.vel), `pace tick ${tick}: not finite`);
  }
});

// Count the respawns (jumps of more than 3 m in one tick) and the ticks the
// player claims to stand with nothing under them, over `ticks` ticks.
function watch(s, ticks, input = () => ({})) {
  let respawns = 0;
  let floating = 0;
  for (let tick = 0; tick < ticks; tick++) {
    const before = s.player.pos.clone();
    step(s, input(tick));
    if (s.player.pos.distanceTo(before) > 3) respawns++;
    const { player, ship } = s;
    const feet = deckLocal(ship, player.pos);
    const onDeck = Math.abs(feet.y) < 1e-6 && supported(ship.parts, feet.x, feet.z, 0);
    const onGround = groundAt(player.pos.x, player.pos.z) !== null;
    if (player.grounded && !onDeck && !onGround) floating++;
    assert.ok(finite(player.pos) && finite(player.vel), `tick ${tick}: not finite`);
  }
  return { respawns, floating };
}

// The landing faces the dock across a short stretch of island. A player who
// walks that way falls off; the deep-fall respawn must set them down on solid
// ground again, not on the helmless hull's missing helm square.
test("walking off the landing toward the dock costs one respawn and ends on the island", () => {
  const s = piloted();
  loseHelm(s);
  const dock = docks[0];
  const { respawns, floating } = watch(s, 1830, (tick) => {
    if (tick >= 30) return {};
    const dx = dock.x - s.player.pos.x;
    const dz = dock.z - s.player.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    return { x: dx / len, z: dz / len };
  });
  assert.ok(respawns <= 1, `${respawns} respawns`);
  assert.equal(floating, 0);
  assertOnIsland(s, "after 30 s");
});

// Drop the player far below a helmless hull, as a fall off any edge would.
function dropBelow(s) {
  s.player.pos.set(s.ship.pos.x, s.ship.pos.y - 40, s.ship.pos.z);
  s.player.vel.set(0, -24, 0);
  s.player.grounded = false;
  s.player.onIsland = false;
}

test("a deep fall from a helmless hull with no dock lands on the nearest deck square", () => {
  withDocks([], () => {
    const s = piloted();
    loseHelm(s);
    dropBelow(s);
    const { respawns, floating } = watch(s, 600);
    assert.equal(respawns, 1);
    assert.equal(floating, 0);
    assert.ok(s.player.grounded && !s.player.onIsland);
    // The player fell straight below the origin: the keel square is nearest.
    const feet = deckLocal(s.ship, s.player.pos);
    assert.ok(feet.distanceTo({ x: 0, y: 0, z: 0 }) < 1e-6, `feet at ${feet.toArray()}`);
  });
});

test("a deep fall with nothing to stand on never claims the ground", () => {
  withDocks([], () => {
    const parts = { hull: piece("keel", 0, 0), helm: piece("helm", -1, 0) };
    parts[cell(0, 0, 2)] = piece("pillar", 0, 0, 2);
    const s = piloted(parts);
    s.ship.parts.helm.health = 0;
    step(s);
    dropBelow(s);
    const { floating } = watch(s, 120);
    assert.equal(floating, 0);
    assert.equal(s.player.grounded, false);
  });
});

// The pilot who loses the helm stops flying the altitude by hand on that tick.
// A hold stays where the pilot left it and the ship keeps it, unpiloted; with
// no hold the ship hovers where it is.
test("a pilot flying the altitude by hand when the helm goes leaves the hold consistent", () => {
  for (const hold of [true, false]) {
    const s = piloted();
    if (hold) setAltitudeTarget(s, 2);
    for (let i = 0; i < 30; i++) step(s, { lift: 1 }); // by hand
    assert.equal(s.ship.altitudeManual, hold);
    s.ship.parts[HELM].health = 0;
    step(s, { lift: 1 });
    assert.equal(s.piloting, false);
    assert.equal(s.ship.altitudeManual, false, `hold ${hold}: still flown by hand`);
    const target = s.ship.altitudeTarget;
    if (hold) assert.ok(Number.isFinite(target), `target ${target}`);
    else assert.equal(target, null);
    const altitude = s.ship.altitude;
    for (let i = 0; i < 600; i++) {
      step(s, { lift: 1 }); // nobody is at the helm, so the command does nothing
      assert.equal(s.ship.altitudeManual, false);
      assert.equal(s.ship.altitudeTarget, target);
    }
    assert.ok(Math.abs(s.ship.altitude - (hold ? target : altitude)) < 1e-9, `${s.ship.altitude}`);
  }
});

// detachBroken treats any health that is not above zero as broken, so a helm
// below zero is a lost helm. The root keel never detaches, so a helmless hull
// with no dock still has a square to stand on even with the root at zero.
test("a helm below zero health is lost like a broken one, and the root keel stays", () => {
  const s = piloted();
  s.ship.parts[HELM].health = -1;
  step(s);
  assert.equal(s.piloting, false);
  assertOnIsland(s, "health -1");
  withDocks([], () => {
    const t = piloted();
    t.ship.parts.hull.health = 0;
    loseHelm(t);
    assert.ok(Object.hasOwn(t.ship.parts, "hull"), "the root stays fitted");
    assert.ok(t.player.grounded && !t.player.onIsland);
    assert.ok(deckLocal(t.ship, t.player.pos).distanceTo({ x: -3, y: 0, z: 0 }) < 1e-9);
  });
});

// A NaN health makes fly() return a NaN ship pose before the part detaches
// (a fly() issue, outside recovery). Recovery must still never claim a
// surface: the pilot leaves the helm and nothing holds them up.
test("a helm at NaN health ends piloting and never claims a surface", () => {
  const s = piloted();
  s.ship.parts[HELM].health = Number.NaN;
  const pose = s.player.pos.clone();
  step(s);
  assert.equal(s.piloting, false);
  assert.equal(s.player.grounded, false);
  assert.equal(s.player.onIsland, false);
  assert.ok(finite(s.player.pos) && s.player.pos.distanceTo(pose) < 1);
});

// Recovery ends any climb by setting it to null; the field stays present.
test("recovery leaves player.climb present and null", () => {
  const s = piloted();
  s.player.climb = { ledge: true, progress: 0.5 };
  s.ship.parts[HELM].health = 0;
  step(s);
  assert.ok(Object.hasOwn(s.player, "climb"));
  assert.equal(s.player.climb, null);
  withDocks([], () => {
    const t = piloted();
    loseHelm(t);
    t.player.pos.set(t.ship.pos.x, t.ship.pos.y - 40, t.ship.pos.z); // deep fall
    t.player.grounded = false;
    t.player.climb = null;
    for (let i = 0; i < 5; i++) step(t);
    assert.ok(Object.hasOwn(t.player, "climb"));
    assert.equal(t.player.climb, null);
  });
});

test("a helm lost while nobody is piloting leaves the player alone", () => {
  const s = createState();
  install(s, example(false), true);
  s.player.pos.set(-3, 0, 0); // on the keel square aft of the helm (ship at rest)
  for (let i = 0; i < 20; i++) step(s);
  const before = deckLocal(s.ship, s.player.pos);
  loseHelm(s);
  for (let i = 0; i < 60; i++) step(s);
  assert.equal(s.piloting, false);
  assert.equal(s.player.onIsland, false);
  assert.ok(s.player.grounded);
  assert.ok(deckLocal(s.ship, s.player.pos).distanceTo(before) < 1e-6);
});

test("the starter hull has no helm tile to lose and keeps piloting", () => {
  const s = createState();
  toggleHelm(s);
  for (let i = 0; i < 600; i++) step(s, { thrust: 1, steer: 0.3 });
  assert.equal(s.piloting, true);
  assert.equal(s.player.onIsland, false);
});

test("with a second helm fitted, losing one keeps the pilot at the other", () => {
  const parts = example(false);
  parts[cell(-3, 1)] = piece("helm", -3, 1);
  const s = piloted(parts);
  loseHelm(s);
  assert.equal(s.piloting, true);
  for (let i = 0; i < 60; i++) step(s, { thrust: 1 });
  const local = deckLocal(s.ship, s.player.pos);
  assert.ok(Math.abs(local.x - (-3 - 0.16)) < 1e-6 && Math.abs(local.z - 1) < 1e-6);
});

// No dock, or none with a landing: fall back to the nearest deck square.
for (const [label, list] of [
  ["no dock at all", []],
  ["no valid landing", [{ x: 1, y: 0, z: 3, r: 4, island: 99 }]],
]) {
  test(`with ${label}, the pilot is set down on the nearest deck square`, () => {
    withDocks(list, () => {
      const s = piloted();
      loseHelm(s);
      assert.equal(s.piloting, false);
      assert.equal(s.player.onIsland, false);
      assert.ok(s.player.grounded);
      // The keel square aft of the lost helm is the nearest footing.
      const local = deckLocal(s.ship, s.player.pos);
      assert.ok(local.distanceTo({ x: -3, y: 0, z: 0 }) < 1e-9);
      for (let tick = 0; tick < 600; tick++) {
        step(s);
        const feet = deckLocal(s.ship, s.player.pos);
        assert.ok(s.player.grounded, `tick ${tick}: fell off the deck`);
        assert.ok(Math.abs(feet.y) < 1e-6, `tick ${tick}: feet at ${feet.y}`);
        assert.ok(supported(s.ship.parts, feet.x, feet.z, 0), `tick ${tick}: off the deck`);
        assert.ok(finite(s.player.pos) && finite(s.player.vel), `tick ${tick}: not finite`);
      }
    });
  });
}

test("with no dock and no deck to stand on, the player is left to normal physics", () => {
  withDocks([], () => {
    // A pillar over the keel blocks the only deck square.
    const parts = { hull: piece("keel", 0, 0), helm: piece("helm", -1, 0) };
    parts[cell(0, 0, 2)] = piece("pillar", 0, 0, 2);
    const s = piloted(parts);
    const pose = s.player.pos.clone();
    const vel = s.player.vel.clone();
    s.ship.parts.helm.health = 0;
    // detachBroken moves the player nowhere; the fallback must not either.
    const before = s.player.pos.clone();
    step(s);
    assert.equal(s.piloting, false);
    assert.equal(s.player.grounded, false); // nothing holds them up
    assert.equal(s.player.onIsland, false);
    assert.ok(s.player.pos.distanceTo(before) < 1e-9);
    assert.ok(finite(pose) && finite(vel));
    const y = s.player.pos.y;
    for (let i = 0; i < 30; i++) step(s);
    assert.ok(s.player.pos.y < y - 1, "the player should fall, not hover");
    assert.ok(finite(s.player.pos) && finite(s.player.vel));
  });
});

test("helm-loss recovery is deterministic", () => {
  const run = () => {
    const s = piloted();
    loseHelm(s);
    for (let i = 0; i < 120; i++) step(s, { x: i < 60 ? 1 : 0 });
    return JSON.stringify({ player: s.player, ship: s.ship, piloting: s.piloting });
  };
  assert.equal(run(), run());
});

test("a hull with an intact helm keeps piloting normally", () => {
  const s = createState();
  install(s, example(false), true);
  toggleHelm(s);
  for (let i = 0; i < 40; i++) step(s, { thrust: 1 });
  assert.ok(moduleOf(s.ship.parts, "helm"));
  assert.equal(s.piloting, true);
});
