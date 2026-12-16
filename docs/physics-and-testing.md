# Physics and testing

The physics runs in `src/sim.js` and the modules it imports. It is deterministic
so the same inputs always give the same result. Tests rely on that.

## Determinism rules

- **Fixed time step.** One tick is `DT = 1 / 60` seconds. The simulation never
  reads the wall clock; `state.time` is a running sum of `DT`.
- **Inputs are plain data.** `step(state, input)` takes a plain object
  (`x`, `z`, `jump`, `thrust`, `steer`, `lift`, `reel`). No browser event or DOM
  reaches the simulation.
- **No randomness.** The world is built from fixed numbers. Island shapes are
  procedural but seeded by constants, so they are identical every run.
- **No renderer.** The simulation imports only `vendor/three.core.min.js`, the
  math build, and never the renderer. This is what lets it run under Node.

The rendering rate is separate from the tick rate. The same input trace should end
at the same pose whether the browser draws at 30, 60 or 120 frames per second.

> Plan, not shipped: a saved input-trace harness that replays a run at 30 and 120
> FPS and checks the end pose within tolerance is roadmap item 0 and is not yet
> built. The rules above are what makes it possible; the harness itself is future
> work. Do not describe it as existing.

## Repeatable-input tests

Tests live in `test/` and use the Node built-in runner (`node:test`) with
`node:assert/strict`. They import directly from `src/` and `vendor/`, so they need
no browser.

A physics test drives the simulation with a fixed loop and fixed inputs, then
asserts on the resulting pose or state. Examples from `test/`:

- Build a state with `createState()`.
- Call `step(state, input)` a fixed number of times with a known input.
- Assert positions and velocities within a tight tolerance (for example `1e-8` or
  `1e-6`), or assert an exact state such as `rope.length` or `impact.part`.

Use fixed starting poses and fixed loop counts. Never depend on timing, order of
real events, or random values.

## What a regression test must show

For each bug fix, add a test that:

1. **Reproduces the bug first.** Written against the old code, the assertion fails.
   This proves the test catches the real fault, not something else.
2. **Passes after the fix.** The same test, unchanged, passes on the fixed code.
3. **Uses repeatable inputs.** A fixed start pose and a fixed input loop, so the
   result is the same on every machine and every run.
4. **Asserts the real behaviour.** Check the pose, velocity or state that the bug
   got wrong, not a proxy.
5. **Keeps the safety tests green.** The existing tests for related behaviour must
   still pass.

## How to run the checks

Use Node 22 or newer.

```
npm ci --registry https://registry.npmjs.org/
npm run check
```

The `--registry` flag is required. The machine's default npm points at an internal
registry that returns 401 for these packages; the public registry installs them
cleanly.

`npm run check` runs Biome (`biome check src test`) and then the tests
(`node --test`). Both must pass. The current baseline is 46 tests passing, Biome
clean. Continuous integration runs the same `npm run check` on every push and pull
request (`.github/workflows/check.yml`) and also confirms the vendored Three.js
files match the installed package.
