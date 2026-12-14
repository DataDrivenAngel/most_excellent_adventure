import assert from "node:assert/strict";
import test from "node:test";
import { collide } from "../src/contact.js";
import {
  bare,
  cell,
  deckHeight,
  disconnected,
  example,
  launchError,
  piece,
  placementError,
  supported,
} from "../src/hull.js";
import { starter, stats } from "../src/parts.js";
import { anchor, createState, deckLocal, install, step, toggleHelm } from "../src/sim.js";
import { Vector3 } from "../vendor/three.core.min.js";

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

test("a raised platform supports landing from above and walking underneath", () => {
  const parts = starter();
  parts[cell(0, 2)] = piece("beam", 0, 2);
  parts[cell(0, 2, 2)] = piece("riser", 0, 2, 2);
  parts[cell(1, 2, 2)] = piece("tile", 1, 2, 2);
  assert.deepEqual(disconnected(parts), []);
  const at = (y) => ({ x: 0, y, z: 2 });
  assert.equal(deckHeight(parts, at(2.2), at(1.8), 0, false), 2);
  assert.equal(deckHeight(parts, at(0.1), at(-0.1), 0, false), 0);
  assert.equal(deckHeight(parts, at(1.8), at(2.1), 0, false), null);
  delete parts[cell(0, 2)];
  assert.equal(disconnected(parts).length, 2);
});
test("panels are directional and do not support feet or a new row", () => {
  const parts = bare();
  assert.ok(placementError(parts, piece("panel", 0, 1)));
  const panel = piece("panel", 0, 1, 0, 1);
  assert.equal(placementError(parts, panel), "");
  parts[cell(0, 1)] = panel;
  assert.ok(!supported(parts, 0, 1));
  assert.ok(placementError(parts, piece("tile", 0, 2)));
});

test("custom hull geometry drives launch, helm position, moving anchors and respawn", () => {
  const s = createState();
  const parts = example(false);
  assert.equal(launchError(parts), "");
  install(s, parts, true);
  const feet = deckLocal(s.ship, s.player.pos);
  assert.equal(feet.x, -2.16);
  toggleHelm(s);
  for (let i = 0; i < 80; i++) step(s, { steer: 1, thrust: 1 });
  assert.ok(deckLocal(s.ship, s.player.pos).distanceTo(feet) < 1e-6);
  assert.ok(deckLocal(s.ship, anchor(s.ship)).distanceTo(new Vector3(1, 3.6, 1.9)) < 1e-6);
  const hit = { part: cell(3, 1), local: new Vector3(0.1, 0, 0.2) };
  assert.ok(deckLocal(s.ship, anchor(s.ship, hit)).distanceTo(new Vector3(3.1, 0, 1.2)) < 1e-6);
  toggleHelm(s);
  s.player.grounded = false;
  s.player.pos.y = -60;
  step(s);
  assert.ok(deckLocal(s.ship, s.player.pos).distanceTo(feet) < 1e-6);
});

test("mirrored thrust and mass distribution affect custom hull handling", () => {
  const small = example(false),
    large = example(true);
  assert.equal(launchError(large), "");
  assert.ok(stats(small).acceleration > stats(large).acceleration);
  assert.ok(stats(small).turn > stats(large).turn);
  assert.equal(stats(small).bias, 0);
  small[cell(-2, 2)].health = 0;
  assert.ok(stats(small).bias < 0);
  small[cell(-2, 2)].health = 100;
  small[cell(-2, -2)].health = 0;
  assert.ok(stats(small).bias > 0);
  const craft = bare();
  craft[cell(-1, 0)] = piece("helm", -1, 0);
  craft[cell(1, 0)] = piece("sail", 1, 0);
  craft[cell(-2, 0)] = piece("beam", -2, 0);
  craft[cell(-3, 0)] = piece("cruise", -3, 0);
  assert.equal(stats(craft).bias, 0);
  assert.equal(launchError(craft), "");
  assert.ok(placementError(craft, piece("tile", -4, 0)));
  assert.ok(placementError(craft, piece("helm", 0, 1)));
  delete craft[cell(-1, 0)];
  assert.ok(launchError(craft));
});

test("turning does not move the keel when changing engine mass", () => {
  const s = createState();
  install(s, example(true), true);
  toggleHelm(s);
  for (let i = 0; i < 90; i++) step(s, { steer: 1, thrust: 0.5 });
  const { pos, vel } = s.ship;
  const before = [...pos, ...vel];
  const draft = structuredClone(s.ship.parts);
  draft[cell(-2, 3)].type = "light";
  install(s, draft, false);
  assert.deepEqual([...pos, ...vel], before);
});
