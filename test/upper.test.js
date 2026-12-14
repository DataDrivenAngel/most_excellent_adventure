import assert from "node:assert/strict";
import test from "node:test";
import { assemble, blueprint } from "../src/blueprint.js";
import {
  cell,
  disconnected,
  example,
  lookout,
  piece,
  placementError,
  snapAccess,
  supported,
} from "../src/hull.js";
import { starter, stats } from "../src/parts.js";
import { climbLadder, createState, deckLocal, install, step, toggleHelm } from "../src/sim.js";

function put(parts, type, x, z, y = 2, rotation = 0) {
  const p = piece(type, x, z, y, rotation);
  assert.equal(placementError(parts, p), "");
  parts[cell(x, z, y)] = p;
}

test("starter and skiff accept a raised deck directly over a clear floor", () => {
  for (const parts of [starter(), example(false)]) {
    put(parts, "riser", 2, 1);
    put(parts, "tile", 3, 1);
    assert.ok(supported(parts, 3, 1, 2));
    assert.deepEqual(assemble(blueprint(parts)), parts);
    assert.ok(placementError(parts, piece("riser", 5, 4, 2)));
  }
});
test("a separate pillar supports a beam and extension, never a mid-height floor", () => {
  const parts = starter();
  put(parts, "pillar", 2, 1, 1);
  put(parts, "beam", 2, 1);
  put(parts, "tile", 3, 1);
  assert.deepEqual(assemble(blueprint(parts)), parts);
  assert.equal(supported(parts, 2, 1, 1), false);
  delete parts[cell(2, 1, 1)];
  assert.equal(disconnected(parts).length, 2);
  assert.throws(() => assemble(blueprint(parts)));
});
test("sail and boom clearance applies in either installation order and on load", () => {
  const parts = example(false);
  put(parts, "riser", -2, 1);
  put(parts, "tile", -1, 1);
  const p = piece("tile", -1, 0, 2);
  assert.match(placementError(parts, p), /boom/);
  parts[cell(-1, 0, 2)] = p;
  assert.throws(() => assemble(blueprint(parts)), /mast|boom/);
  delete parts[cell(1, 0)];
  assert.match(placementError(parts, piece("sail", 1, 0)), /mast/);
  assert.match(placementError(starter(), piece("riser", 0, 0, 2)), /mast/);
});

test("walk up and down both access slopes without losing ground at the lip", () => {
  for (const z of [-2, 2]) {
    const s = createState();
    install(s, assemble(blueprint(lookout())), true);
    s.player.pos.set(0, 0, z);
    for (let i = 0; i < 94; i++) {
      step(s, { x: i < 43 ? 1 : i < 50 ? 0 : -1 });
      assert.equal(s.player.grounded, true, `z=${z} tick ${i}`);
      if (i === 46) assert.equal(deckLocal(s.ship, s.player.pos).y, 2);
    }
    assert.equal(deckLocal(s.ship, s.player.pos).y, 0);
  }
});
test("ladder travels both ways on a moving ship and an open hatch lets you drop", () => {
  const s = createState();
  install(s, lookout(), true);
  s.player.pos.set(2, 0, 1);
  s.ship.vel.x = 3;
  s.ship.turn = 0.4;
  for (const h of [2, 0]) {
    climbLadder(s);
    assert.ok(s.player.climb);
    for (let i = 0; i < 67; i++) step(s);
    const feet = deckLocal(s.ship, s.player.pos);
    assert.ok(s.player.grounded && Math.abs(feet.y - h) < 1e-5);
  }
  const t = createState();
  install(t, lookout(), true);
  t.player.pos.set(2, 2, 0);
  step(t);
  assert.ok(!t.player.grounded);
  for (let i = 0; i < 38; i++) step(t);
  assert.ok(t.player.grounded && deckLocal(t.ship, t.player.pos).y === 0);
});
test("ramp reserves its whole run and needs both endpoints", () => {
  const parts = lookout();
  assert.match(placementError(parts, piece("tile", 1, 2, 2)), /ramp/);
  delete parts[cell(1, 2)];
  assert.ok(disconnected(parts).includes(cell(2, 2, 2)));
  assert.throws(() => assemble(blueprint(parts)));
});

test("overhead planks stop both jump impulses but a hatch leaves headroom", () => {
  for (const hatch of [false, true]) {
    const s = createState();
    install(s, lookout(), true);
    s.player.pos.set(hatch ? 2 : 3, 0, 0);
    let maxHeight = 0;
    for (let i = 0; i < 65; i++) {
      step(s, { jump: i === 0 || i === 22 });
      maxHeight = Math.max(maxHeight, deckLocal(s.ship, s.player.pos).y);
    }
    assert.ok(hatch ? maxHeight > 2 : maxHeight < 0.06, `height ${maxHeight}`);
  }
});

test("lower walkway stays usable and a support cannot be walked through", () => {
  const s = createState(),
    parts = example(true);
  put(parts, "pillar", 2, 1, 1);
  put(parts, "tile", 2, 1);
  put(parts, "tile", 1, 1);
  install(s, parts, true);
  s.player.pos.set(0, 0, 1);
  for (let i = 0; i < 42; i++) step(s, { x: 1 });
  const feet = deckLocal(s.ship, s.player.pos);
  assert.ok(feet.x > 1.5 && feet.x < 1.75 && s.player.grounded);
});

test("equal mass carried higher increases bank and still recovers", () => {
  const trials = [];
  for (const y of [0, 2]) {
    const s = createState(),
      parts = starter();
    for (const sign of [-1, 1]) {
      put(parts, "riser", 0, sign);
      for (const x of [0, -1, 1]) put(parts, "tile", x, 2 * sign, y);
    }
    install(s, assemble(blueprint(parts)), true);
    const { height, mass } = stats(parts);
    s.ship.pos.set(-150, 0, -150);
    toggleHelm(s);
    for (let i = 0; i < 120; i++) step(s, { steer: 1, thrust: 1 });
    const bank = Math.abs(s.ship.bank);
    trials.push({ height, mass, bank });
    for (let i = 0; i < 240; i++) step(s);
    assert.ok(Math.abs(s.ship.bank) < 0.005);
  }
  const [low, high] = trials;
  assert.equal(high.mass, low.mass);
  assert.ok(high.height > low.height + 0.2);
  assert.ok(high.bank > low.bank * 1.08);
  assert.ok(stats(lookout()).height > stats(example(true)).height);
});

test("access arrows find a landing even if the selected rotation faces away", () => {
  const parts = starter();
  put(parts, "riser", 2, 1);
  for (const type of ["stairs", "ladder"]) {
    const p = snapAccess(parts, piece(type, 3, 1, 2));
    assert.equal(p.rotation, 2);
    assert.equal(placementError(parts, p), "");
  }
  const ramp = snapAccess(parts, piece("ramp", 3, 1, 2));
  assert.equal(ramp.rotation, 2);
  parts[cell(3, 1, 2)] = ramp;
  assert.deepEqual(assemble(blueprint(parts)), parts);
  assert.match(placementError(parts, piece("pillar", 4, 1, 1)), /ramp/);
});
