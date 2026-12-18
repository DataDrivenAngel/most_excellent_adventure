import assert from "node:assert/strict";
import test from "node:test";
import { createState, moor, mooringCheck } from "../src/sim.js";
import { groundAt, islands } from "../src/terrain.js";

// A damaged or corrupt restored ship still gets a mooring check: the screen
// reads it every frame, so it must never throw.

const DAMAGE = {
  "no parts left": (ship) => {
    ship.parts = {};
  },
  "the hull part gone": (ship) => {
    delete ship.parts.hull;
  },
  "the port engine gone": (ship) => {
    delete ship.parts.port;
  },
  "a piece of a type not in the catalog": (ship) => {
    ship.parts["1,0,0"] = { type: "bogus", x: 1, y: 0, z: 0, rotation: 0, health: 100 };
  },
  "parts null": (ship) => {
    ship.parts = null;
  },
};

// Off island 1's rim on its east side, in shore reach of an intact starter.
function besideIsland1() {
  const land = islands[1];
  const a = Math.PI / 32;
  let rim = 0;
  while (
    groundAt(land.x + (rim + 0.05) * Math.cos(a), land.z + (rim + 0.05) * Math.sin(a)) !== null
  )
    rim += 0.05;
  const top = groundAt(land.x + (rim - 1) * Math.cos(a), land.z + (rim - 1) * Math.sin(a));
  return [land.x + (rim + 4.5) * Math.cos(a), top + 1, land.z + (rim + 4.5) * Math.sin(a)];
}

const fieldsFiniteOrNull = (check, label) => {
  for (const [key, value] of Object.entries(check))
    if (typeof value === "number") assert.ok(Number.isFinite(value), `${label}: ${key}`);
  for (const key of ["distance", "rise", "radius", "speed"])
    assert.ok(check[key] === null || Number.isFinite(check[key]), `${label}: ${key}`);
};

test("damaged parts: the check and moor never throw, and away from a berth they refuse", () => {
  const places = { "out of reach": [25, -1, -50], "open sky": [200, 0, 200] };
  for (const [where, pos] of Object.entries(places))
    for (const [what, damage] of Object.entries(DAMAGE)) {
      const label = `${where}, ${what}`;
      const s = createState();
      s.ship.pos.set(...pos);
      damage(s.ship);
      const before = JSON.stringify(s);
      const check = mooringCheck(s);
      assert.equal(check.ok, false, label);
      assert.equal(check.reason, "far", label);
      fieldsFiniteOrNull(check, label);
      assert.equal(moor(s), false, label);
      assert.equal(JSON.stringify(s), before, `${label}: a refused moor wrote state`);
    }
});

test("damaged parts beside a shore: the check is plain data and moor agrees with it", () => {
  for (const [what, damage] of Object.entries(DAMAGE)) {
    const s = createState();
    s.ship.pos.set(...besideIsland1());
    damage(s.ship);
    const check = mooringCheck(s);
    assert.equal(typeof check.ok, "boolean", what);
    fieldsFiniteOrNull(check, what);
    assert.deepEqual(JSON.parse(JSON.stringify(check)), check, what);
    assert.equal(moor(s), check.ok, what);
  }
  const intact = createState();
  intact.ship.pos.set(...besideIsland1());
  assert.equal(mooringCheck(intact).kind, "shore");
  assert.equal(mooringCheck(intact).ok, true);
});
