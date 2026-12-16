import assert from "node:assert/strict";
import test from "node:test";
import { createState, step } from "../src/sim.js";
import { flatten, replay, sampleTrace } from "../src/trace.js";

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
