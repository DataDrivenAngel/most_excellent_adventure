// A deterministic input-trace harness. No renderer, wall clock or browser input here.
// The sim advances in whole DT ticks, so a recorded trace ends at the same pose no
// matter the render frame rate. This module replays a trace through the same
// fixed-timestep accumulator the game loop uses and lets a test prove that.

import { createState, DT, step } from "./sim.js";

// A trace is a list of segments; each applies one input for `ticks` sim steps.
// Flattened, it is the exact sequence of inputs the sim consumes, one per DT.
export function flatten(trace) {
  const inputs = [];
  for (const segment of trace) {
    const ticks = segment.ticks ?? 1;
    for (let i = 0; i < ticks; i++) inputs.push(segment.input ?? {});
  }
  return inputs;
}

// Replay a trace as if rendered at `fps` frames per second. Each frame adds its
// slice of wall time to the accumulator (clamped like the game loop), then the
// sim drains whole DT ticks from it. The pose at the end does not depend on fps.
// `setup` initializes state before tick zero, for traces that begin in a mode such
// as helm control. Returns the final state and the number of ticks actually run.
export function replay(trace, fps, setup) {
  const inputs = flatten(trace);
  const state = createState();
  setup?.(state);
  const frameDt = 1 / fps;
  const duration = inputs.length * DT;
  let accumulator = 0;
  let elapsed = 0;
  let tick = 0;
  const drain = () => {
    // The tolerance absorbs floating-point drift in the accumulated frame times
    // so the same tick lands on every frame rate.
    while (accumulator >= DT - 1e-9 && tick < inputs.length) {
      step(state, inputs[tick]);
      tick++;
      accumulator -= DT;
    }
  };
  while (elapsed < duration - 1e-9) {
    accumulator += Math.min(frameDt, 0.1);
    elapsed += frameDt;
    drain();
  }
  return { state, tick };
}

// A short representative trace: run across the deck, jump off, then steer in the
// air. Enough motion to catch any frame-rate dependence, and it ends airborne and
// well away from the spawn (short enough not to fall far enough to respawn).
export function sampleTrace() {
  return [
    { ticks: 25, input: { z: 1 } },
    { ticks: 1, input: { z: 1, jump: true } },
    { ticks: 60, input: { x: 1 } },
    { ticks: 30, input: { x: -1, z: -1 } },
  ];
}
// A ship-motion characterization trace. It begins after helm entry and exercises
// thrust, turning, banking, altitude response, and coasting without terrain contact.
export function shipMotionTrace() {
  return [
    { ticks: 45, input: { thrust: 1, lift: 0.5 } },
    { ticks: 90, input: { thrust: 1, steer: 0.65, lift: 0.4 } },
    { ticks: 75, input: { thrust: 0.35, steer: -0.4, lift: -0.15 } },
    { ticks: 45, input: { thrust: 0, steer: 0, lift: 0 } },
  ];
}

// A wind-only sail trace. The starter rig is at the helm with a fixed breeze;
// zero helm inputs isolate the sail contribution from engine thrust and turning.
export function shipWindTrace() {
  return [{ ticks: 200, input: { thrust: 0, steer: 0, lift: 0 } }];
}
