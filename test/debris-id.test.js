import assert from "node:assert/strict";
import test from "node:test";
import { cell, example } from "../src/hull.js";
import { createState, install, step } from "../src/sim.js";

// A debris id names one body for the whole life of a state. A refit clears the
// bodies, but the id counter never goes backwards, so a future server cannot see
// one id name two different bodies in one session.

function breakTile(s, id) {
  s.ship.parts[id].health = 0;
  step(s, {});
  return s.ship.debris.at(-1).id;
}

test("a refit clears debris but the next broken part gets a new id", () => {
  const s = createState();
  install(s, example(false), true);
  const first = breakTile(s, cell(0, 1));
  const counter = s.ship.debrisNextId;
  install(s, example(false), true);
  assert.deepEqual(s.ship.debris, []);
  assert.equal(s.ship.debrisNextId, counter);
  const second = breakTile(s, cell(0, -1));
  assert.ok(second > first, `second id ${second} is not above first ${first}`);
});

test("the debris id counter survives a JSON round trip after a refit", () => {
  const s = createState();
  install(s, example(false), true);
  breakTile(s, cell(0, 1));
  install(s, example(false), true);
  const restored = JSON.parse(JSON.stringify(s.ship));
  assert.equal(restored.debrisNextId, s.ship.debrisNextId);
  assert.ok(restored.debrisNextId > 0);
});

test("a refit repairs a missing or corrupt id counter, so ids stay integers", () => {
  for (const bad of [undefined, Number.NaN, -1, 1.5, "3"]) {
    const s = createState();
    if (bad === undefined) delete s.ship.debrisNextId;
    else s.ship.debrisNextId = bad;
    install(s, example(false), true);
    const first = breakTile(s, cell(0, 1));
    const second = breakTile(s, cell(0, -1));
    assert.ok(Number.isInteger(first) && first >= 0, `${String(bad)}: first id ${first}`);
    assert.ok(Number.isInteger(second) && second > first, `${String(bad)}: second id ${second}`);
  }
});

test("a refit keeps a valid id counter", () => {
  const s = createState();
  s.ship.debrisNextId = 7;
  install(s, example(false), true);
  assert.equal(s.ship.debrisNextId, 7);
});

test("a restored state without the counter gets integer ids before any refit", () => {
  const s = createState();
  install(s, example(false), true);
  delete s.ship.debrisNextId;
  const id = breakTile(s, cell(0, 1));
  assert.equal(id, 0);
  assert.equal(s.ship.debrisNextId, id + 1);
});

test("a corrupt counter resumes one past the largest live id", () => {
  const s = createState();
  install(s, example(false), true);
  breakTile(s, cell(0, 1));
  breakTile(s, cell(0, -1));
  const largest = Math.max(...s.ship.debris.map((b) => b.id));
  s.ship.debrisNextId = Number.NaN;
  const id = breakTile(s, cell(1, 0));
  assert.equal(id, largest + 1);
  assert.equal(s.ship.debrisNextId, id + 1);
});

test("an unsafe counter never gives two bodies one id", () => {
  for (const refit of [false, true]) {
    const s = createState();
    install(s, example(false), true);
    s.ship.debrisNextId = 2 ** 53;
    if (refit) install(s, example(false), true);
    breakTile(s, cell(0, 1));
    breakTile(s, cell(0, -1));
    const ids = s.ship.debris.map((b) => b.id);
    assert.equal(new Set(ids).size, ids.length, `refit ${refit}: ids ${ids}`);
    assert.ok(ids.every(Number.isSafeInteger), `refit ${refit}: ids ${ids}`);
  }
});
