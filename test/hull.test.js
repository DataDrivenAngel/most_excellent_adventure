import assert from "node:assert/strict";
import test from "node:test";
import { collide } from "../src/contact.js";
import { cell, disconnected, piece, placementError, supported } from "../src/hull.js";
import { starter, stats } from "../src/parts.js";
import { createState, deckLocal, step } from "../src/sim.js";

test("a socket extends the banked deck and carries the player across its seam", () => {
  for (const sign of [-1, 1]) {
    const s = createState();
    s.player.pos.set(0, 0, sign);
    const p = piece("tile", 0, sign * 2);
    assert.equal(placementError(s.ship.parts, p), "");
    s.ship.parts[cell(p.x, p.z)] = p;
    assert.equal(stats(s.ship.parts).mass, 1024);
    s.ship.turn = 0.4;
    for (let i = 0; i < 16; i++) step(s, { z: sign });
    const feet = deckLocal(s.ship, s.player.pos);
    assert.ok(s.player.grounded && Math.abs(feet.z) > 1.6 && Math.abs(feet.y) < 1e-5);
    assert.ok(!supported(starter(), feet.x, feet.z));
    for (let i = 0; i < 15; i++) step(s, { z: sign });
    assert.ok(!s.player.grounded);
  }
});

test("removing the only connection flags loose tiles, alternate paths work", () => {
  const parts = starter();
  for (const [x, z] of [
    [0, 2],
    [0, 3],
    [1, 3],
    [1, 2],
  ])
    parts[cell(x, z)] = piece("tile", x, z);
  assert.ok(placementError(parts, piece("tile", 0, 2)));
  delete parts[cell(0, 2)];
  assert.deepEqual(disconnected(parts), []);
  delete parts[cell(1, 2)];
  assert.equal(disconnected(parts).length, 2);
});

test("an outer tile hits terrain and removing it clears the contact", () => {
  const { ship } = createState();
  const id = cell(0, 5);
  for (let z = 2; z <= 5; z++) ship.parts[cell(0, z)] = piece("tile", 0, z);
  ship.pos.set(1, 0.35, 7);
  assert.equal(collide(ship, id)?.part, id);
  delete ship.parts[id];
  assert.equal(collide(ship, id), null);
});
