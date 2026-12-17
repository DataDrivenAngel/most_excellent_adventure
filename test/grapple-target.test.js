import assert from "node:assert/strict";
import test from "node:test";
import * as candidatesModule from "../src/grapple-candidates.js";
import { cell, example, piece } from "../src/hull.js";
import {
  anchor,
  attach,
  chest,
  createState,
  grappleTarget,
  hooks,
  install,
  step,
} from "../src/sim.js";
import { Vector3 } from "../vendor/three.core.min.js";

const { isTargetValid, sightEye } = candidatesModule;

// Stale grapple targets. The sim's attach() refuses a target that names no real
// part, carries non-finite coordinates or lies out of reach, whoever calls it.
// isTargetValid() adds the client-side rules (line of sight to rings, a part
// replaced by another type) and decides when game.js drops a held selection.

const sailId = cell(1, 0); // the mast-and-sail module of example(false)
function customShip() {
  const s = createState();
  install(s, example(false), true);
  return s;
}
const airborne = (s) => {
  s.player.grounded = false;
  return s;
};

test("attach refuses part ids that are not own keys of ship.parts", () => {
  for (const part of ["constructor", "__proto__", "toString", "p9_9_0", 5]) {
    const s = airborne(customShip());
    const before = JSON.stringify(s.player);
    attach(s, { local: new Vector3(0, 0, 0), part });
    assert.equal(s.player.rope, null, `accepted part ${String(part)}`);
    assert.equal(JSON.stringify(s.player), before);
  }
});

test("attach refuses non-finite coordinates", () => {
  for (const bad of [NaN, Infinity, -Infinity]) {
    for (const target of [
      { fixed: new Vector3(bad, 0, 0) },
      { fixed: { x: 0, y: bad, z: 0 } },
      { local: new Vector3(0, 0, bad) },
      { local: new Vector3(bad, 0, 0), part: cell(0, 1) },
    ]) {
      const s = airborne(customShip());
      attach(s, target);
      assert.equal(s.player.rope, null, `accepted ${JSON.stringify(target)} with ${bad}`);
    }
  }
});

test("attach refuses a point beyond rope reach", () => {
  const s = airborne(createState());
  attach(s, { fixed: s.player.pos.clone().add(new Vector3(0, chest + 24.01, 0)) });
  assert.equal(s.player.rope, null);
  attach(s, { fixed: s.player.pos.clone().add(new Vector3(0, chest + 23.99, 0)) });
  assert.ok(s.player.rope);
});

test("attach refuses ring ids that do not name a ring, without throwing", () => {
  for (const id of [-1, hooks.length, 0.5, "0", "length", null, {}, [], true]) {
    const s = airborne(createState());
    assert.doesNotThrow(() => attach(s, id), `threw on ${JSON.stringify(id)}`);
    assert.equal(s.player.rope, null, `accepted ring ${JSON.stringify(id)}`);
  }
});

test("attach refuses a ring on a custom hull whose sail mount is gone", () => {
  const s = airborne(customShip());
  delete s.ship.parts[sailId];
  assert.doesNotThrow(() => attach(s, 0));
  assert.equal(s.player.rope, null);
});

test("attach refuses a part-less ship point on a custom hull", () => {
  // Every custom-hull mesh names its part; only the fixed starter has part-less
  // geometry, so a part-less point on a custom hull is not on the ship.
  const s = airborne(customShip());
  attach(s, { local: new Vector3(0, 0, 0) });
  assert.equal(s.player.rope, null);
  const starter = airborne(createState());
  attach(starter, { local: new Vector3(0, 0, 0) });
  assert.ok(starter.player.rope);
});

test("attach accepts a parsed-JSON anchor and stores plain, serializable data", () => {
  const s = airborne(createState());
  const sent = JSON.parse(JSON.stringify({ fixed: new Vector3(1, 0, 12) }));
  assert.doesNotThrow(() => attach(s, sent));
  const rope = s.player.rope;
  assert.ok(rope);
  assert.deepEqual(JSON.parse(JSON.stringify(rope)), rope);
  assert.ok(anchor(s.ship, rope.index).distanceTo(new Vector3(1, 0, 12)) < 1e-12);
  const local = airborne(customShip());
  attach(local, JSON.parse(JSON.stringify({ local: new Vector3(0, 0, 0), part: cell(0, 1) })));
  assert.ok(local.player.rope);
  assert.deepEqual(JSON.parse(JSON.stringify(local.player.rope)), local.player.rope);
});

test("the attached target is a copy the caller cannot move afterwards", () => {
  const s = airborne(createState());
  const fixed = new Vector3(1, 0, 12);
  attach(s, { fixed });
  fixed.set(100, 100, 100);
  assert.ok(anchor(s.ship, s.player.rope.index).distanceTo(new Vector3(1, 0, 12)) < 1e-12);
});

test("a ring rope lets go without throwing when the custom sail breaks", () => {
  const s = airborne(customShip());
  attach(s, 0);
  assert.equal(s.player.rope?.index, 0);
  s.ship.parts[sailId].health = 0;
  assert.doesNotThrow(() => step(s));
  assert.equal(s.ship.parts[sailId], undefined);
  assert.equal(s.player.rope, null);
  assert.ok(s.player.vel.toArray().every(Number.isFinite));
  for (let i = 0; i < 30; i++) step(s);
  assert.ok(s.player.pos.toArray().every(Number.isFinite));
});

test("a ring target is valid in reach and sight, and stale once out of reach", () => {
  const s = createState();
  assert.equal(isTargetValid(s, 0), true);
  assert.equal(isTargetValid(s, 1), true);
  s.ship.pos.set(40, 0, 0);
  assert.equal(isTargetValid(s, 0), false);
  assert.equal(isTargetValid(s, 1), false);
});

test("a ring target is stale once something blocks the line of sight", () => {
  const s = createState();
  // Eyes at (-1, 3.4, 2.7), looking at ring 1 straight through the mast.
  s.player.pos.set(-1, 3.4 - (sightEye(s.player).y - s.player.pos.y), 2.7);
  s.player.grounded = false;
  assert.equal(isTargetValid(s, 1), false);
  assert.equal(isTargetValid(s, 0), true);
});

test("a ring target is stale once its sail mount breaks off", () => {
  const s = customShip();
  assert.equal(isTargetValid(s, 0), true);
  s.ship.parts[sailId].health = 0;
  step(s);
  assert.equal(isTargetValid(s, 0), false);
  assert.equal(isTargetValid(s, 1), false);
});

test("a part target is stale once the part is removed, replaced or broken", () => {
  const target = () => ({ local: new Vector3(0.1, 0, 0.2), part: cell(0, 1), type: "tile" });
  const intact = customShip();
  assert.equal(isTargetValid(intact, target()), true);

  const removed = customShip();
  delete removed.ship.parts[cell(0, 1)];
  assert.equal(isTargetValid(removed, target()), false);

  const replaced = customShip();
  replaced.ship.parts[cell(0, 1)] = piece("crate", 0, 1);
  assert.equal(isTargetValid(replaced, target()), false);

  const broken = customShip();
  broken.ship.parts[cell(0, 1)].health = 0;
  assert.equal(isTargetValid(broken, target()), true); // still fitted this tick
  step(broken);
  assert.equal(isTargetValid(broken, target()), false);
});

test("a part breaking while both roped and selected clears both", () => {
  const s = airborne(customShip());
  const target = { local: new Vector3(0, 0, 0), part: cell(0, 1), type: "tile" };
  attach(s, target);
  assert.ok(s.player.rope);
  s.ship.parts[cell(0, 1)].health = 0;
  step(s);
  assert.equal(s.player.rope, null);
  assert.equal(isTargetValid(s, target), false);
});

test("a surface target is stale once out of reach; garbage is never valid", () => {
  const s = createState();
  const fixed = new Vector3(1, 0, 12); // the practice island top, about 11 m away
  assert.equal(isTargetValid(s, { fixed }), true);
  s.player.pos.set(1, 0, 40);
  assert.equal(isTargetValid(s, { fixed }), false);
  for (const junk of [null, undefined, {}, "0", { fixed: { x: NaN, y: 0, z: 0 } }]) {
    assert.equal(isTargetValid(s, junk), false, `accepted ${JSON.stringify(junk)}`);
  }
});

test("a ring target goes stale exactly once as the ship drifts out of reach", () => {
  const s = createState();
  s.player.pos.set(1, 0, 12); // on the practice island
  s.player.onIsland = true;
  const history = [];
  for (let i = 0; i < 600; i++) {
    s.ship.vel.x = 6; // hold a steady drift against the hull's drag
    step(s);
    history.push(isTargetValid(s, 0));
  }
  assert.equal(history[0], true);
  assert.equal(history.at(-1), false);
  const flips = history.filter((v, i) => i > 0 && v !== history[i - 1]).length;
  assert.equal(flips, 1);
});

test("a rope from a parsed-JSON target swings exactly like one from vectors", () => {
  const pose = (s) => [...s.player.pos.toArray(), ...s.player.vel.toArray(), s.player.rope?.length];
  const a = airborne(createState());
  const b = airborne(createState());
  const fixed = new Vector3(-2, 6, 3);
  attach(a, { fixed });
  attach(b, JSON.parse(JSON.stringify({ fixed })));
  assert.deepEqual(b.player.rope, a.player.rope);
  for (let t = 0; t < 120; t++) {
    step(a, { x: 1, reel: -0.5 });
    step(b, { x: 1, reel: -0.5 });
    assert.deepEqual(pose(b), pose(a), `diverged at tick ${t + 1}`);
  }
  assert.ok(a.player.rope);
});

test("a ring rope on an intact custom hull holds over many ticks", () => {
  const s = airborne(customShip());
  attach(s, 1);
  for (let i = 0; i < 120; i++) step(s, { reel: -1 });
  assert.equal(s.player.rope?.index, 1);
  assert.ok(s.player.pos.toArray().every(Number.isFinite));
});

test("ring id -0 is stored as 0 and survives a JSON round trip", () => {
  const s = airborne(createState());
  assert.ok(Object.is(grappleTarget(s.ship, -0), 0));
  attach(s, -0);
  assert.ok(s.player.rope);
  assert.ok(Object.is(s.player.rope.index, 0));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(s.player.rope)), s.player.rope);
});
