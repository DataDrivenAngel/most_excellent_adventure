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

test("one object reached by two paths is caught, and a vector field must stay finite", () => {
  const s = createState();
  s.ship.impact = { part: "x" };
  s.player.rope = { index: s.ship.impact, length: 1, pull: 0 };
  assert.equal(notPlain(s), "state.player.rope.index: the same object as state.ship.impact");
  const t = createState();
  t.ship.vel.x = Number.NaN;
  assert.equal(notPlain(t), "state.ship.vel: not a finite vector");
});
