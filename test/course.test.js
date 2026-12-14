import assert from "node:assert/strict";
import test from "node:test";
import { crossedGate, gates, guidance } from "../src/course.js";
import { createState, step, toggleHelm } from "../src/sim.js";
import { Vector3 } from "../vendor/three.core.min.js";

test("only crossing the opening counts, including the return trip", () => {
  const gate = gates[0];
  const a = new Vector3(30, 0, 0),
    b = new Vector3(34, 0, 0);
  assert.ok(crossedGate(a, b, gate));
  assert.ok(crossedGate(b, a, gate));
  assert.ok(!crossedGate(b, b, gate));
  a.y = b.y = 10;
  assert.ok(!crossedGate(a, b, gate));
});
test("a pilot can finish all three rings in sequence", () => {
  const state = createState();
  toggleHelm(state);
  for (let i = 0; i < 1800 && state.passed < gates.length; i++) {
    const ship = state.ship;
    const gate = gates[state.passed];
    const { x, z } = gate.clone().sub(ship.pos);
    const angle = ship.yaw + Math.atan2(z, x);
    const clamp = (n) => Math.max(-1, Math.min(1, n));
    step(state, { thrust: 0.65, steer: clamp(angle * 1.5), lift: clamp(gate.y - ship.altitude) });
  }
  assert.equal(state.passed, gates.length);
  assert.match(guidance(state.ship, state.passed), /complete/);
});
