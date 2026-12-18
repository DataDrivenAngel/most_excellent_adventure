import assert from "node:assert/strict";
import test from "node:test";
import { createState } from "../src/sim.js";
import { Vector3 } from "../vendor/three.core.min.js";
import { assertPlainState, notPlain } from "./.helpers/plain-data.js";

// The JSON-clean walker used by seeded play and the strike run: each clause
// must catch its kind of value anywhere in state, and a fresh state passes.

test("a fresh state is plain data", () => {
  const s = createState();
  assert.equal(notPlain(s), null);
  assertPlainState(s);
});

test("the walker names each kind of value a JSON copy would not restore", () => {
  const cases = [
    [Number.NaN, "NaN"],
    [Number.POSITIVE_INFINITY, "Infinity"],
    [-0, "-0"],
    [undefined, "undefined"],
    [() => 0, "a function"],
    [Symbol("s"), "a symbol"],
    [1n, "a bigint"],
    [new Map(), "a Map object"],
    [new Vector3(), "object"],
    [Object.create({ x: 1 }), "object"],
    [Object.assign([1, 2], { extra: 3 }), "extra array keys"],
    [new (class Bag extends Array {})(), "an array subclass"],
    // biome-ignore lint/suspicious/noSparseArray: the hole is the point
    [[1, , 3], "a hole"],
    [{ [Symbol("k")]: 1 }, "symbol keys"],
    [Object.defineProperty({}, "x", { value: 1, enumerable: false }), "not enumerable"],
    [Object.defineProperty({}, "x", { get: () => 1, enumerable: true }), "an accessor"],
  ];
  for (const [bad, reason] of cases) {
    for (const where of ["debris", "impact", "dockContact", "moored", "debrisNextId"]) {
      const s = createState();
      s.ship.debris.push({ id: 1, age: 0 });
      s.ship[where] = where === "debris" ? [{ id: 1, age: bad }] : { deep: [bad] };
      const found = notPlain(s);
      assert.ok(found?.startsWith(`state.ship.${where}`), `${where} ${reason}: ${found}`);
      assert.ok(found.includes(reason), `${where}: expected "${reason}", got ${found}`);
      assert.throws(() => assertPlainState(s), `${where} ${reason}`);
    }
  }
});

test("one object reached by two paths is caught", () => {
  const s = createState();
  s.ship.impact = { part: "x" };
  s.player.rope = { index: s.ship.impact, length: 1, pull: 0 };
  assert.equal(notPlain(s), "state.player.rope.index: the same object as state.ship.impact");
});

// The same state with its top-level keys in the other order: the answer must
// not depend on which path the walk meets first.
const reversed = (s) => Object.fromEntries(Object.entries(s).reverse());

test("a vector path holds the sim's vector with own keys x, y, z only, finite and not -0", () => {
  const cases = [
    [
      "a Map attached to ship.wind",
      (s) => {
        s.ship.wind.meta = new Map();
      },
      "state.ship.wind: own keys x, y, z, meta, not x, y, z",
    ],
    [
      "an extra NaN key on ship.vel",
      (s) => {
        s.ship.vel.w = Number.NaN;
      },
      "state.ship.vel: own keys x, y, z, w, not x, y, z",
    ],
    [
      "a hidden key on ship.pos",
      (s) => Object.defineProperty(s.ship.pos, "h", { value: 1 }),
      "state.ship.pos: own keys x, y, z, h, not x, y, z",
    ],
    [
      "a symbol key on player.vel",
      (s) => {
        s.player.vel[Symbol("k")] = 1;
      },
      "state.player.vel: own keys x, y, z, Symbol(k), not x, y, z",
    ],
    [
      "a Map with x, y, z as ship.vel",
      (s) => {
        s.ship.vel = Object.assign(new Map(), { x: 0, y: 0, z: 0 });
      },
      "state.ship.vel: a Map object, not a vector",
    ],
    [
      "a plain { x, y, z } as ship.vel",
      (s) => {
        s.ship.vel = { x: 0, y: 0, z: 0 };
      },
      "state.ship.vel: a Object object, not a vector",
    ],
    [
      "null as player.run",
      (s) => {
        s.player.run = null;
      },
      "state.player.run: not a vector",
    ],
    [
      "player.run is ship.wind",
      (s) => {
        s.player.run = s.ship.wind;
      },
      "state.player.run: the same object as state.ship.wind",
    ],
    [
      "player.vel is ship.vel",
      (s) => {
        s.player.vel = s.ship.vel;
      },
      "state.player.vel: the same object as state.ship.vel",
    ],
    [
      "player.pos is ship.pos",
      (s) => {
        s.player.pos = s.ship.pos;
      },
      "state.player.pos: the same object as state.ship.pos",
    ],
    [
      "NaN in ship.vel.x",
      (s) => {
        s.ship.vel.x = Number.NaN;
      },
      "state.ship.vel.x: NaN",
    ],
    [
      "Infinity in player.pos.z",
      (s) => {
        s.player.pos.z = Number.POSITIVE_INFINITY;
      },
      "state.player.pos.z: Infinity",
    ],
    // Seeded play on all four hulls, seeds 1 to 6, never leaves -0 in a vector, so it is not allowed.
    [
      "-0 in ship.vel.x",
      (s) => {
        s.ship.vel.x = -0;
      },
      "state.ship.vel.x: -0",
    ],
    [
      "-0 in player.run.y",
      (s) => {
        s.player.run.y = -0;
      },
      "state.player.run.y: -0",
    ],
    [
      "an accessor for ship.wind.x",
      (s) => Object.defineProperty(s.ship.wind, "x", { get: () => 0 }),
      "state.ship.wind.x: an accessor",
    ],
    [
      "a Map attached to climb.from",
      (s) => {
        s.player.climb = { progress: 0, from: Object.assign(s.ship.pos.clone(), { m: new Map() }) };
      },
      "state.player.climb.from: own keys x, y, z, m, not x, y, z",
    ],
  ];
  for (const [label, plant, reason] of cases) {
    const s = createState();
    plant(s);
    assert.equal(notPlain(s), reason, label);
    assert.ok(notPlain(reversed(s)), `${label}, keys reversed`);
    assert.throws(() => assertPlainState(s), label);
  }
});

test("player.climb.p may be one ship part and nothing else, in either key order", () => {
  const climbOn = (s, extra = {}) => {
    s.player.climb = {
      p: s.ship.parts.hull,
      high: { x: 0, z: 0 },
      down: false,
      progress: 0,
      ...extra,
    };
    return s;
  };
  const legal = climbOn(createState());
  assert.equal(notPlain(legal), null, "the ladder climb holds its own part record");
  assert.equal(notPlain(reversed(legal)), null, "and keys reversed");
  const misuse = [
    [
      "climb.p is ship.debris",
      (s) => {
        s.player.climb = { p: s.ship.debris, progress: 0 };
      },
    ],
    [
      "climb.p is ship.wind",
      (s) => {
        s.player.climb = { p: s.ship.wind, progress: 0 };
      },
    ],
    [
      "climb.p is ship.parts itself",
      (s) => {
        s.player.climb = { p: s.ship.parts, progress: 0 };
      },
    ],
    [
      "climb.p is ship.dockContact",
      (s) => {
        s.ship.dockContact = { dock: 0, clear: 0, struck: 0, berthed: true };
        s.player.climb = { p: s.ship.dockContact, progress: 0 };
      },
    ],
    [
      "climb.p is a fresh Map",
      (s) => {
        s.player.climb = { p: new Map(), progress: 0 };
      },
    ],
    ["climb.q also holds the part", (s) => climbOn(s, { q: s.ship.parts.hull })],
    ["climb.high is the part", (s) => climbOn(s, { high: s.ship.parts.hull })],
    [
      "the rope also holds the part",
      (s) => {
        climbOn(s);
        s.player.rope = { index: s.ship.parts.hull, length: 1, pull: 0 };
      },
    ],
    [
      "one part under two ids",
      (s) => {
        climbOn(s);
        s.ship.parts.twin = s.ship.parts.hull;
      },
    ],
    [
      "the part left ship.parts but ship.impact holds it",
      (s) => {
        climbOn(s);
        s.ship.impact = s.ship.parts.hull;
        delete s.ship.parts.hull;
      },
    ],
  ];
  for (const [label, plant] of misuse) {
    const s = createState();
    plant(s);
    assert.ok(notPlain(s), label);
    assert.ok(notPlain(reversed(s)), `${label}, keys reversed`);
  }
});
