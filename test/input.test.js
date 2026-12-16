import assert from "node:assert/strict";
import test from "node:test";
import { readInput } from "../src/commands.js";
import { attach, createState, step, toggleHelm } from "../src/sim.js";
import { snapshot } from "../src/snapshot.js";

const wire = (state) => JSON.stringify(snapshot(state));
const hostile = [Number.NaN, Infinity, -Infinity, "1", null, undefined, {}, [1]];

// Run the same session with two input functions and require identical snapshots.
function assertSame(setup, inputA, inputB, ticks) {
  const a = setup();
  const b = setup();
  for (let t = 0; t < ticks; t++) {
    step(a, inputA(t));
    step(b, inputB(t));
    assert.equal(wire(b), wire(a), `diverged at tick ${t + 1}`);
  }
  return a;
}

const atHelm = () => {
  const s = createState();
  toggleHelm(s);
  return s;
};

test("oversized helm axes fly exactly like full deflection", () => {
  // The security probe: thrust 50 for 10 s reached 548 m/s before clamping.
  const s = assertSame(
    atHelm,
    () => ({ thrust: 1, steer: -1, lift: 1 }),
    () => ({ thrust: 50, steer: -1e9, lift: 1e300 }),
    600,
  );
  assert.ok(Math.hypot(s.ship.vel.x, s.ship.vel.z) < 15);
});

test("non-finite or non-numeric helm axes count as neutral", () => {
  for (const bad of hostile) {
    const s = assertSame(
      atHelm,
      (t) => (t === 30 ? { thrust: 0.5 } : { thrust: 0.5, steer: 0.2 }),
      (t) => (t === 30 ? { thrust: 0.5, steer: bad, lift: bad } : { thrust: 0.5, steer: 0.2 }),
      90,
    );
    assert.ok(s.ship.pos.toArray().every(Number.isFinite));
  }
});

test("reel is clamped and a non-finite reel leaves the line length finite", () => {
  assertSame(
    tethered,
    () => ({ reel: -1 }),
    () => ({ reel: -40 }),
    60,
  );
  for (const bad of hostile) {
    const s = assertSame(
      tethered,
      () => ({ reel: 0 }),
      () => ({ reel: bad }),
      20,
    );
    assert.ok(Number.isFinite(s.player.rope.length));
  }
});

test("honest walking input passes through unchanged", () => {
  // game.js rotates the stick by camera yaw, so honest components reach √2.
  for (const [x, z] of [
    [0.6, -0.4],
    [1.3, 0.5],
    [Math.SQRT2, 0],
    [-Math.SQRT1_2 - 0.7, Math.SQRT1_2],
  ]) {
    const read = readInput({ x, z });
    assert.equal(read.x, x);
    assert.equal(read.z, z);
  }
});

test("oversized walking keeps its heading", () => {
  assertSame(
    createState,
    () => ({ x: 2.6, z: 1 }),
    () => ({ x: 5.2, z: 2 }),
    60,
  );
  assertSame(
    createState,
    () => ({ x: 1, z: 0 }),
    () => ({ x: 1e300, z: 0 }),
    60,
  );
});

// Each field with the session that exercises it: walking on deck, the helm, or a line.
const tethered = () => {
  const s = createState();
  attach(s);
  return s;
};
const fields = {
  x: createState,
  z: createState,
  thrust: atHelm,
  steer: atHelm,
  lift: atHelm,
  reel: tethered,
};

test("every field treats NaN and ±Infinity as neutral and never throws", () => {
  for (const [field, setup] of Object.entries(fields))
    for (const bad of [Number.NaN, Infinity, -Infinity]) {
      const s = assertSame(
        setup,
        () => ({ [field]: 0 }),
        () => ({ [field]: bad }),
        120,
      );
      for (const v of [...s.ship.pos.toArray(), ...s.player.pos.toArray()])
        assert.ok(Number.isFinite(v), `${field}=${bad} left a non-finite pose`);
    }
});

test("every field limits an oversized value to full deflection", () => {
  for (const [field, setup] of Object.entries(fields))
    for (const sign of [1, -1])
      assertSame(
        setup,
        () => ({ [field]: sign }),
        () => ({ [field]: 50 * sign }),
        120,
      );
});

test("non-finite walking axes count as zero and jump must be exactly true", () => {
  for (const bad of hostile)
    assertSame(
      createState,
      () => ({ x: 1 }),
      () => ({ x: 1, z: bad }),
      40,
    );
  for (const jump of [1, "true", {}, [true]])
    assertSame(
      createState,
      () => ({}),
      () => ({ jump }),
      40,
    );
});

test("a missing or non-object input is neutral", () => {
  for (const input of [undefined, null, 5, "w", []])
    assertSame(
      createState,
      () => ({}),
      () => input,
      30,
    );
});
