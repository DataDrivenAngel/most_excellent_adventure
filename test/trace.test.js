import assert from "node:assert/strict";
import test from "node:test";
import { createState, step, toggleHelm } from "../src/sim.js";
import { flatten, replay, sampleTrace, shipMotionTrace, shipWindTrace } from "../src/trace.js";

// The fixed-timestep loop advances the sim in whole DT ticks, so a recorded
// input trace must end at the same pose no matter the render frame rate.
test("an input trace ends at the same pose at 30, 60 and 120 fps", () => {
  const trace = sampleTrace();
  const ticks = flatten(trace).length;
  const r30 = replay(trace, 30);
  const r60 = replay(trace, 60);
  const r120 = replay(trace, 120);

  // Every frame rate runs exactly the recorded number of sim ticks.
  assert.equal(r30.tick, ticks);
  assert.equal(r60.tick, ticks);
  assert.equal(r120.tick, ticks);

  // The trace must actually move the player, or "same pose" would prove nothing.
  const fresh = createState().player;
  assert.ok(r60.state.player.pos.distanceTo(fresh.pos) > 1);

  // The final pose and velocity match across frame rates (bit-identical ticks).
  for (const other of [r30, r120]) {
    assert.ok(other.state.player.pos.distanceTo(r60.state.player.pos) < 1e-9);
    assert.ok(other.state.player.vel.distanceTo(r60.state.player.vel) < 1e-9);
  }
});

// replay must reproduce a plain one-tick-per-input run at 60 fps exactly.
test("replay at 60 fps matches stepping the flattened trace directly", () => {
  const trace = sampleTrace();
  const inputs = flatten(trace);
  const direct = createState();
  for (const input of inputs) step(direct, input);
  const viaReplay = replay(trace, 60).state;
  assert.deepEqual(viaReplay.player.pos.toArray(), direct.player.pos.toArray());
  assert.deepEqual(viaReplay.player.vel.toArray(), direct.player.vel.toArray());
});

function shipSnapshot(state) {
  const { ship } = state;
  return {
    position: ship.pos.toArray(),
    velocity: ship.vel.toArray(),
    yaw: ship.yaw,
    turn: ship.turn,
    bank: ship.bank,
    rollRate: ship.rollRate,
    drive: ship.drive,
    altitude: ship.altitude,
  };
}

// This tolerance is for same-source Node replay after accumulator arithmetic. It
// permits rounding in frame accumulation, not cross-runtime physics equivalence.
function assertSnapshotClose(actual, expected, tolerance = 1e-9) {
  for (const field of ["position", "velocity"]) {
    for (const [index, value] of actual[field].entries())
      assert.ok(Math.abs(value - expected[field][index]) < tolerance, `${field}[${index}] drifted`);
  }
  for (const field of ["yaw", "turn", "bank", "rollRate", "drive", "altitude"])
    assert.ok(Math.abs(actual[field] - expected[field]) < tolerance, `${field} drifted`);
}

// Preserve the current analytic ship response while fly() moves behind a module
// boundary. Helm entry is setup for now; it becomes a tick-zero command once the
// command stream exists.
test("a helm trace preserves ship motion at 30, 60 and 120 fps", () => {
  const trace = shipMotionTrace();
  const ticks = flatten(trace).length;
  // Change these only in a separately reviewed, intentional ship-behavior change.
  const expected = {
    position: [19.51912937831282, 2.9375868387632345, 9.248934596473092],
    velocity: [3.1750563165231536, -0.516427208772065, 2.6660864671304703],
    yaw: -0.6086179737567545,
    turn: 0.04695149607396274,
    bank: -0.027348649943138688,
    rollRate: 0.08733644342070403,
    drive: 0.04284104903999228,
    altitude: 3.1500000000000288,
  };
  const replays = [30, 60, 120].map((fps) => replay(trace, fps, toggleHelm));
  const reference = shipSnapshot(replays[1].state);

  for (const replayed of replays) {
    assert.equal(replayed.tick, ticks);
    assert.equal(replayed.state.piloting, true);
    assert.equal(replayed.state.ship.impact, null);
    assert.equal(replayed.state.ship.recoveredAt, null); // never foundered
    assertSnapshotClose(shipSnapshot(replayed.state), reference);
  }
  assertSnapshotClose(reference, expected);

  const direct = createState();
  toggleHelm(direct);
  for (const input of flatten(trace)) step(direct, input);
  assertSnapshotClose(shipSnapshot(direct), reference);
});

// Keep wind-driven motion characterized before the flight-force seam moves sail
// evaluation. Helm entry and the constant wind are setup until commands can set both.
test("a fixed wind trace preserves sail motion at 30, 60 and 120 fps", () => {
  const trace = shipWindTrace();
  const wind = [6, 0, 2];
  const setup = (state) => {
    state.ship.wind.set(...wind);
    toggleHelm(state);
  };
  // Golden values recorded against the current sail model. The sail's drag curve
  // and angle convention are under review (aero.js); when that lands as a
  // deliberate change, re-record these.
  const expected = {
    position: [0.6813379789149372, -0.08419623970064519, 0.32362205932867766],
    velocity: [0.2914069401282495, -0.34428274458612707, 0.137380168724369],
    yaw: 0,
    turn: 0,
    bank: 0,
    rollRate: 0,
    drive: 0,
    altitude: 0,
  };
  const replays = [30, 60, 120].map((fps) => replay(trace, fps, setup));
  const reference = shipSnapshot(replays[1].state);

  for (const replayed of replays) {
    assert.equal(replayed.tick, flatten(trace).length);
    assert.equal(replayed.state.piloting, true);
    assert.equal(replayed.state.ship.impact, null);
    assert.equal(replayed.state.ship.recoveredAt, null); // never foundered
    assert.deepEqual(replayed.state.ship.wind.toArray(), wind);
    assertSnapshotClose(shipSnapshot(replayed.state), reference);
  }
  assertSnapshotClose(reference, expected);

  // Wind must move the ship measurably versus still air. Direction-agnostic on
  // purpose: the sail force direction depends on the aero model under review, so
  // assert the horizontal displacement, not a particular sign.
  const stillAir = replay(trace, 60, toggleHelm).state;
  const driftX = reference.position[0] - stillAir.ship.pos.x;
  const driftZ = reference.position[2] - stillAir.ship.pos.z;
  assert.ok(Math.hypot(driftX, driftZ) > 0.1);

  const direct = createState();
  setup(direct);
  for (const input of flatten(trace)) step(direct, input);
  assertSnapshotClose(shipSnapshot(direct), reference);
});
