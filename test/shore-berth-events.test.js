import assert from "node:assert/strict";
import test from "node:test";
import { WIND } from "../src/aero.js";
import { collide } from "../src/contact.js";
import { cell, example } from "../src/hull.js";
import { mooringLine, ropePoints } from "../src/mooring-layout.js";
import { makeMooringView } from "../src/mooring-view.js";
import {
  createState,
  deckLocal,
  install,
  moor,
  mooringCheck,
  step,
  toggleHelm,
} from "../src/sim.js";
import { ceilingAt, dockLanding, groundAt, islands, nearestDock } from "../src/terrain.js";
import { Group } from "../vendor/three.module.min.js";
import { restoreInto } from "./mooring-cases.js";

// What happens to a shore berth when something else happens to the ship: the
// helm breaks away under the pilot, the ship is refitted, or the state goes
// through JSON. The berth and its stake stay put, and a pilot set down lands
// on an island's top, never inside the rock.

const json = (value) => JSON.stringify(value);
const HELM = cell(-2, 0); // the helm tile of example(false)
const BEARINGS = Array.from({ length: 8 }, (_, k) => (k * Math.PI) / 4 + Math.PI / 32);

function rimAlong(land, a) {
  let r = 0;
  while (groundAt(land.x + (r + 0.05) * Math.cos(a), land.z + (r + 0.05) * Math.sin(a)) !== null)
    r += 0.05;
  return r;
}

// The first shore berth found round an island for a hull, level with the top
// 3 to 6 m off the rim, with the player at the station install puts them.
function shoreBerth(index, parts) {
  const land = islands[index];
  for (const a of BEARINGS) {
    const rim = rimAlong(land, a);
    const top = groundAt(land.x + (rim - 1) * Math.cos(a), land.z + (rim - 1) * Math.sin(a));
    for (const off of [3, 4.5, 6]) {
      const s = createState();
      s.ship.wind.set(WIND.x, 0, WIND.z);
      install(s, structuredClone(parts), true);
      s.ship.pos.set(land.x + (rim + off) * Math.cos(a), top, land.z + (rim + off) * Math.sin(a));
      s.ship.yaw = Math.atan2(-Math.cos(a), -Math.sin(a));
      if (collide({ ...s.ship, pos: s.ship.pos.clone(), vel: s.ship.vel.clone() })) continue;
      const check = mooringCheck(s);
      if (!check.ok || check.kind !== "shore") continue;
      install(s, s.ship.parts, true);
      assert.equal(moor(s), true);
      return s;
    }
  }
  assert.fail(`no shore berth round island ${index}`);
}

const berthOf = (s) => json({ moored: s.ship.moored, pos: s.ship.pos, yaw: s.ship.yaw });

// The player stands on an island's top: ground under them, on it, not under
// any rock, every value finite.
function assertOnTop(s, label) {
  const { player: p } = s;
  const ground = groundAt(p.pos.x, p.pos.z);
  assert.notEqual(ground, null, `${label}: no ground under ${p.pos.toArray()}`);
  assert.ok(Math.abs(p.pos.y - ground) < 1e-9, `${label}: y ${p.pos.y}, ground ${ground}`);
  const underside = ceilingAt(p.pos.x, p.pos.z);
  assert.ok(underside === null || underside < ground, `${label}: inside the rock`);
  assert.ok(p.grounded && p.onIsland, `${label}: not standing`);
  for (const v of [p.pos, p.vel, p.run]) assert.ok(v.toArray().every(Number.isFinite), label);
}

test("losing the helm while shore-moored sets the pilot down on a dock landing; the berth holds", () => {
  for (const index of islands.keys()) {
    const label = `island ${index}`;
    const s = shoreBerth(index, example(false));
    toggleHelm(s);
    assert.equal(s.piloting, true, label);
    const berth = berthOf(s);
    const stake = mooringLine(s).stake;
    s.ship.parts[HELM].health = 0;
    step(s);
    assert.equal(s.ship.parts[HELM], undefined, `${label}: the helm did not break away`);
    assert.equal(s.piloting, false, label);
    assertOnTop(s, label);
    const landing = dockLanding(nearestDock(s.ship.pos.x, s.ship.pos.z));
    assert.deepEqual(s.player.pos.toArray(), [landing.x, landing.y, landing.z], label);
    for (let i = 0; i < 120; i++) step(s, { thrust: 1, lift: 1 });
    assert.equal(berthOf(s), berth, `${label}: the berth moved`);
    assert.deepEqual(mooringLine(s).stake, stake, label);
    assertOnTop(s, `${label} after 120 ticks`);
  }
});

test("a helmless hull's deep fall while shore-moored lands on a dock landing too", () => {
  for (const index of islands.keys()) {
    const label = `island ${index}`;
    const s = shoreBerth(index, example(false));
    toggleHelm(s);
    s.ship.parts[HELM].health = 0;
    step(s);
    s.player.onIsland = false;
    s.player.grounded = false;
    s.player.pos.set(s.ship.pos.x, s.ship.pos.y - 40, s.ship.pos.z);
    assert.ok(deckLocal(s.ship, s.player.pos).y < -30, label);
    step(s);
    assertOnTop(s, label);
    assert.equal(s.ship.moored.kind, "shore", label);
  }
});

// The Shipyard refuses a refit whose new parts reach into the rock at the
// berth ("Move clear of the cliff", refit.js); this is that check, for a
// whole new hull.
function blocked(s, parts) {
  const ship = { ...s.ship, parts, pos: s.ship.pos.clone(), vel: s.ship.vel.clone() };
  return Object.keys(parts).some((id) => collide({ ...ship, pos: ship.pos.clone() }, id));
}

test("a refit while shore-moored keeps the berth, the pose and the stake; the rope moves to the new hull", () => {
  const view = makeMooringView(new Group());
  const total = (s) => Object.values(s.ship.parts).reduce((sum, p) => sum + p.health, 0);
  let refits = 0;
  for (const index of islands.keys())
    for (const [name, parts, replace] of [
      ["skiff to sail skiff", example(true), true],
      ["skiff to skiff, in place", example(false), false],
    ]) {
      const label = `island ${index} ${name}`;
      const s = shoreBerth(index, example(false));
      if (blocked(s, parts)) continue;
      const berth = berthOf(s);
      const stake = mooringLine(s).stake;
      install(s, structuredClone(parts), replace);
      const health = total(s);
      for (let i = 0; i < 120; i++) step(s, {});
      assert.equal(berthOf(s), berth, `${label}: the berth moved`);
      assert.equal(total(s), health, `${label}: health lost`);
      assert.equal(collide({ ...s.ship, pos: s.ship.pos.clone(), vel: s.ship.vel.clone() }), null);
      const line = mooringLine(s);
      assert.ok(line, `${label}: no line`);
      assert.deepEqual(line.stake, stake, label);
      assert.deepEqual(line.to, { x: stake.x, y: stake.y + stake.height, z: stake.z }, label);
      view.update(s);
      assert.equal(view.stake.visible, true, label);
      assert.equal(view.rope.visible, true, label);
      refits++;
    }
  // The sail skiff reaches into the rock beside the berths found at islands 2
  // and 3, so the Shipyard would refuse those two.
  assert.equal(refits, 6);
});

test("a shore berth restored from JSON draws the same stake and rope", () => {
  for (const index of islands.keys()) {
    const s = shoreBerth(index, example(false));
    const copy = restoreInto(createState(), JSON.parse(json(s)));
    const line = mooringLine(copy);
    assert.deepEqual(line, mooringLine(s), `island ${index}`);
    assert.deepEqual(ropePoints(line), ropePoints(mooringLine(s)), `island ${index}`);
  }
});
