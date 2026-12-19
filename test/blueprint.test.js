import assert from "node:assert/strict";
import test from "node:test";
import { assemble, blueprint, library } from "../src/blueprint.js";
import { collide } from "../src/contact.js";
import { bare, cell, disconnected, example, piece, pieces, supported } from "../src/hull.js";
import { starter, stats } from "../src/parts.js";
import { createState } from "../src/sim.js";

test("named hulls restore part IDs, transforms, deck footprint and handling independent of array order", () => {
  const parts = example(false);
  parts[cell(0, 2)] = piece("beam", 0, 2, 0, 1);
  parts[cell(0, 2, 2)] = piece("riser", 0, 2, 2);
  for (const craft of [starter(), parts, example(true)]) {
    const data = blueprint(craft);
    data.placements.reverse();
    const copy = assemble(JSON.parse(JSON.stringify(data)));
    assert.deepEqual(copy, craft);
    assert.deepEqual(disconnected(copy), []);
    assert.equal(stats(copy).mass, stats(craft).mass);
    assert.equal(supported(copy, 0, 2, 2), supported(craft, 0, 2, 2));
  }
});

test("a saved design keeps its build material, rejects unknown ones, and still loads legacy files", () => {
  const parts = example(false);
  const id = pieces(parts).find(([pid]) => pid !== "hull")[0];
  parts[id].material = "metal";
  const restored = assemble(JSON.parse(JSON.stringify(blueprint(parts))));
  // The material survives the round trip, so a metal design does not silently
  // revert to wood on reload.
  assert.equal(restored[id].material, "metal");
  assert.deepEqual(restored, parts);
  // Material is consequential, not cosmetic: metal is heavier, so the restored
  // ship outweighs the all-wood original.
  assert.ok(stats(restored).mass > stats(example(false)).mass);
  // A corrupt material value is rejected, never silently accepted.
  const bad = blueprint(parts);
  bad.placements.find((p) => p.material).material = "plutonium";
  assert.throws(() => assemble(bad));
  // Version 1 designs predate the material field and still load as wood.
  const legacy = blueprint(example(false));
  legacy.version = 1;
  assert.doesNotThrow(() => assemble(legacy));
});

test("reject damaged or unsupported files before touching the running craft", () => {
  for (const mutate of [
    (plan) => {
      plan.version = 3;
    },
    (plan) => {
      plan.placements.shift();
    },
    (plan) => {
      plan.placements.push(plan.placements[1]);
    },
    (plan) => {
      plan.placements[1].type = "constructor";
    },
    (plan) => {
      plan.placements[1].rotation = 5;
    },
    (plan) => {
      plan.placements[1].x = 20;
    },
    (plan) => {
      plan.placements.push({ id: cell(5, 5), ...piece("tile", 5, 5) });
    },
  ]) {
    const plan = blueprint(example(true));
    mutate(plan);
    assert.throws(() => assemble(plan));
  }
});

test("a failed save leaves previous hulls intact and health stays out of the file", () => {
  const map = new Map();
  const store = library({
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i],
    getItem: (k) => map.get(k),
    setItem: (k, v) => map.set(k, v),
  });
  const skiff = example(false);
  skiff.hull.health = 22;
  store.save("Skiff", skiff);
  store.save("Raft", example(true));
  assert.throws(() => store.save("Raft", bare()));
  assert.deepEqual(store.names(), ["Raft", "Skiff"]);
  assert.deepEqual(store.load("Skiff"), example(false));
  assert.equal(skiff.hull.health, 22);
  assert.deepEqual(store.load("Raft"), example(true));
  assert.throws(() => store.load("Missing"));
});

test("a restored raft reaches the cliff on a pass that clears the skiff", () => {
  for (const wide of [false, true]) {
    const { ship } = createState();
    ship.parts = assemble(blueprint(example(wide)));
    ship.pos.set(1, -1, 7);
    const impact = collide(ship);
    if (wide) assert.ok(impact);
    else assert.equal(impact, null);
  }
});
