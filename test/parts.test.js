import assert from "node:assert/strict";
import test from "node:test";
import { collide } from "../src/contact.js";
import { bare, catalog, cell, massOf, materials, piece } from "../src/hull.js";
import { damage, starter, stats } from "../src/parts.js";
import { createState, step, toggleHelm } from "../src/sim.js";

function trial(port, starboard) {
  const state = createState();
  const { ship } = state;
  ship.parts.port.type = port;
  ship.parts.starboard.type = starboard;
  toggleHelm(state);
  for (let i = 0; i < 90; i++) step(state, { thrust: 1, lift: 1 });
  return ship;
}

test("both engine sockets affect acceleration, lift and steering", () => {
  const base = trial("cruise", "cruise"),
    fast = trial("racing", "racing"),
    light = trial("light", "light");
  assert.ok(fast.pos.x > base.pos.x && base.pos.x > light.pos.x);
  assert.ok(fast.pos.y < base.pos.y && base.pos.y < light.pos.y);
  assert.equal(base.yaw, 0);
  assert.ok(trial("empty", "cruise").yaw > 0);
  assert.ok(trial("cruise", "empty").yaw < 0);
  assert.equal(trial("empty", "empty").pos.x, 0);
});

test("an engine strike damages the correct pod and removal clears its collider", () => {
  const s = createState();
  const b = s.ship;
  b.pos.set(-2, -1, 0);
  b.altitude = -1;
  b.yaw = Math.PI / 2;
  toggleHelm(s);
  for (let i = 0; i < 180 && !b.impact; i++) step(s, { thrust: -1 });
  assert.equal(b.impact.part, "starboard");
  assert.equal(b.parts.port.health, 100);
  assert.ok(b.parts.starboard.health < 100);
  assert.ok(stats(b.parts).acceleration < 8);
  b.pos.z += 0.05;
  assert.equal(collide(b, "starboard").part, "starboard");
  b.pos.z += 0.05;
  b.parts.starboard.type = "empty";
  assert.equal(collide(b, "starboard"), null);
});

test("gentle docking is safe and disabled engines provide no thrust", () => {
  const parts = starter();
  damage(parts, { part: "hull", speed: 3 });
  assert.deepEqual(parts, starter());
  damage(parts, { part: "starboard", speed: 12 });
  assert.equal(parts.starboard.health, 0);
  assert.equal(stats(parts).acceleration, 4);
  damage(parts, { part: "mast", speed: 6 });
  damage(parts, { part: "hull", speed: 6 });
  assert.ok(stats(parts).drag > stats(starter()).drag);
  assert.ok(stats(parts).turn < stats(starter()).turn);
  assert.deepEqual(createState().ship.parts, starter());
});

test("a part's material scales its mass by the material factor, wood unchanged", () => {
  const wood = piece("panel", 0, 1, 0, 1);
  const metal = { ...wood, material: "metal" };
  assert.equal(massOf(wood), catalog.panel.mass);
  assert.equal(massOf(metal), catalog.panel.mass * materials.metal.factor);
  assert.ok(massOf(metal) > massOf(wood));

  // The same socket on a hull weighs more with a metal panel than a wood one.
  const panelMass = (material) => {
    const parts = bare();
    const p = piece("panel", 0, 1, 0, 1);
    if (material) p.material = material;
    parts[cell(0, 1)] = p;
    return stats(parts).mass;
  };
  assert.ok(panelMass("metal") > panelMass());
  assert.equal(panelMass("metal") - panelMass(), catalog.panel.mass * (materials.metal.factor - 1));
});

test("a prototype-key material falls back to wood, not an inherited member", () => {
  // A client-supplied part could set material to an Object.prototype key.
  // Bracket lookup would resolve these to inherited members with no `factor`,
  // yielding NaN mass; the hasOwn guard must treat them as unknown -> wood.
  for (const key of ["constructor", "__proto__", "hasOwnProperty", "toString"]) {
    const p = { ...piece("panel", 0, 1, 0, 1), material: key };
    assert.equal(massOf(p), catalog.panel.mass, `material "${key}" should weigh as wood`);
    assert.ok(Number.isFinite(massOf(p)));
  }
});

test("a tougher material loses less health from the same impact, wood unchanged", () => {
  const parts = {
    wood: { type: "panel", health: 100 },
    metal: { type: "panel", health: 100, material: "metal" },
  };
  damage(parts, { part: "wood", speed: 9 });
  damage(parts, { part: "metal", speed: 9 });
  // Wood keeps the original loss of round((9 - 3) * 12) = 72.
  assert.equal(parts.wood.health, 28);
  // Metal divides the loss by its durability: round(72 / 2.5) = 29.
  assert.equal(parts.metal.health, 71);
  assert.ok(parts.metal.health > parts.wood.health);
  // The fixed starter is untouched by the material model.
  assert.equal(stats(starter()).mass, 1000);
});
