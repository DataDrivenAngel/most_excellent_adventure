import assert from "node:assert/strict";
import test from "node:test";
import { dockContact } from "../src/contact.js";
import { example, lookout, moduleOf, supported } from "../src/hull.js";
import {
  attach,
  createState,
  deckLocal,
  install,
  moor,
  step,
  toggleHelm,
  unmoor,
} from "../src/sim.js";
import { ceilingAt, docks, groundAt } from "../src/terrain.js";

// Helm loss across presets, places and motions. Every hull preset with a helm
// tile loses it near each dock, far from both, over an island and under one, while idle,
// fast, climbing or just cast off from a berth, and by a dock strike. After the
// loss the player must stand on something for five seconds, never inside an
// island, and walking in eight directions must never trap them in a respawn
// loop. Fixed inputs only.

const SURFACE = 0.05; // m: feet this close to a surface stand on it

function standingOn(s) {
  const { player, ship } = s;
  const ground = groundAt(player.pos.x, player.pos.z);
  if (ground !== null && Math.abs(player.pos.y - ground) <= SURFACE) return "island";
  const local = deckLocal(ship, player.pos);
  for (const h of [0, 2]) {
    if (Math.abs(local.y - h) <= SURFACE && supported(ship.parts, local.x, local.z, h))
      return "deck";
  }
  return null;
}

// True when the point is in island rock: below the top and above the underside.
function inRock({ x, y, z }) {
  const top = groundAt(x, z);
  const bottom = ceilingAt(x, z);
  return top !== null && bottom !== null && y < top - SURFACE && y > bottom + SURFACE;
}

const finite = (v) => [v.x, v.y, v.z].every(Number.isFinite);
const helmId = (parts) => Object.entries(parts).find(([, p]) => p.type === "helm")[0];

const PRESETS = { skiff: () => example(false), raft: () => example(true), lookout };
const PLACES = {
  "the home dock": null,
  "the far dock": (s) => s.ship.pos.set(docks[1].x - 2, 0, docks[1].z - 2),
  "open sky far from both docks": (s) => s.ship.pos.set(120, 0, -80),
  "above an island": (s) => s.ship.pos.set(43, 8, -22),
  "under an island": (s) => s.ship.pos.set(-6, -20, -53),
};
const MOTIONS = {
  idle: {},
  "at full thrust": { thrust: 1 },
  climbing: { lift: 1 },
};

function lose(preset, place, input, cast) {
  const s = createState();
  install(s, PRESETS[preset](), true);
  PLACES[place]?.(s);
  s.ship.altitude = s.ship.pos.y;
  if (cast) assert.equal(moor(s), true, "fixture: moored at the dock");
  toggleHelm(s);
  assert.equal(s.piloting, true, "fixture: at the helm");
  if (cast) unmoor(s);
  for (let i = 0; i < 20; i++) step(s, input);
  if (input.thrust) s.ship.vel.set(12, 0, 5);
  s.ship.parts[helmId(s.ship.parts)].health = 0;
  step(s, input);
  assert.equal(moduleOf(s.ship.parts, "helm"), undefined, "fixture: the helm is gone");
  return s;
}

function watch(s, ticks, input = () => ({})) {
  for (let i = 0; i < ticks; i++) {
    step(s, input(i));
    const p = s.player.pos;
    assert.ok(finite(p) && finite(s.player.vel), `tick ${i}: non-finite player`);
    assert.ok(!inRock(p), `tick ${i}: inside an island at ${p.toArray()}`);
    assert.ok(standingOn(s), `tick ${i}: nothing under the player at ${p.toArray()}`);
  }
}

for (const preset of Object.keys(PRESETS)) {
  test(`${preset}: helm loss anywhere, at any motion, ends standing on solid ground`, () => {
    for (const place of Object.keys(PLACES)) {
      for (const [motion, input] of Object.entries(MOTIONS)) {
        const s = lose(preset, place, input, false);
        assert.equal(s.piloting, false, `${place}, ${motion}: still piloting`);
        watch(s, 300);
      }
    }
  });

  test(`${preset}: helm loss straight after casting off ends standing on the dock island`, () => {
    for (const place of ["the home dock", "the far dock"]) {
      const s = lose(preset, place, { thrust: 1 }, true);
      assert.equal(standingOn(s), "island", place);
      watch(s, 300);
    }
  });
}

test("a dock strike that breaks the helm sets the pilot down on the dock island", () => {
  const s = createState();
  install(s, example(false), true);
  toggleHelm(s);
  const helm = helmId(s.ship.parts);
  s.ship.parts[helm].health = 1;
  const dock = docks[0];
  s.ship.pos.set(dock.x + 3, dock.y, dock.z);
  s.ship.vel.set(-8, 0, 0);
  assert.equal(dockContact(s.ship)?.part, helm, "fixture: the helm takes the strike");
  step(s, {});
  assert.equal(s.ship.impact.part, helm);
  assert.equal(s.piloting, false);
  assert.equal(standingOn(s), "island");
  watch(s, 600);
});

test("a helm lost while the player hangs on a rope leaves the rope alone", () => {
  const s = createState();
  install(s, example(false), true);
  attach(s, 0);
  assert.ok(s.player.rope, "fixture: roped to a ring");
  for (let i = 0; i < 30; i++) step(s, {});
  const before = s.player.pos.clone();
  s.ship.parts[helmId(s.ship.parts)].health = 0;
  step(s, {});
  assert.ok(s.player.rope, "the ring rope still holds");
  assert.ok(s.player.pos.distanceTo(before) < 1, "no teleport while roped");
});

// Walk from the landing in each of 8 directions for `walk` ticks, then idle for
// 10 s. Counts teleports (a jump over 3 m in one tick) while idle.
function walkOff(place, k, walk) {
  const s = lose("skiff", place, { thrust: 1 }, false);
  const a = (k * Math.PI) / 4;
  const move = { x: Math.cos(a), z: Math.sin(a) };
  let previous = s.player.pos.clone();
  let idleTeleports = 0;
  for (let i = 0; i < walk + 600; i++) {
    step(s, i < walk ? move : {});
    const p = s.player.pos;
    assert.ok(finite(p), `dir ${k}, tick ${i}: non-finite`);
    assert.ok(!inRock(p), `dir ${k}, tick ${i}: inside an island at ${p.toArray()}`);
    if (i >= walk + 300 && p.distanceTo(previous) > 3) idleTeleports++;
    previous = p.clone();
  }
  return { s, idleTeleports };
}

for (const place of ["the home dock", "the far dock"]) {
  test(`after helm loss at ${place}, a short step in any of 8 directions stays on the island`, () => {
    for (let k = 0; k < 8; k++) {
      const { s } = walkOff(place, k, 15);
      assert.equal(standingOn(s), "island", `direction ${k}`);
    }
  });

  test(`after helm loss at ${place}, walking off in any direction settles with no respawn loop`, () => {
    for (let k = 0; k < 8; k++) {
      const { s, idleTeleports } = walkOff(place, k, 120);
      assert.equal(idleTeleports, 0, `direction ${k}: respawned while idle`);
      assert.ok(standingOn(s), `direction ${k}: ends unsupported at ${s.player.pos.toArray()}`);
    }
  });
}
