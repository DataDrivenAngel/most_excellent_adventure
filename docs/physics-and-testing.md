# Physics and testing

[ADR 0001](adr/0001-physics-engine.md) evaluates staged Rapier adoption. [Development boundaries](boundaries.md) assigns the physics, lift, trace and sail seams.

The physics runs in `src/sim.js` and the modules it imports. It is deterministic
so the same inputs always give the same result. Tests rely on that.

## Physics models

`sim.js` folds these models into each tick. Every model is additive and
default-off, so a ship that fits none of the parts flies as it did before the
model existed.

- **Materials.** Each part is wood (the default) or metal. `hull.js` scales a
  part's mass by its material factor, and `parts.js` scales impact damage by its
  durability, so metal is heavier and tougher.
- **Lift.** `lift.js` sums the fitted lift pods' capacity and compares it to the
  loaded weight. Enough lift lets the pilot climb, hold or descend; an overloaded
  hull sinks by the deficit and the pilot cannot arrest it. A hull with no pods
  keeps the original hover behaviour.
- **Sail aerodynamics.** With a set wind and a raised mast, `aero.js` computes the
  apparent wind, angle of attack, lift and drag. `sim.js` splits the force into
  drive along the heading and leeway across it; the keel resists most of the
  leeway. Trim offsets the sail chord and reef scales its working area.
- **Cargo mass.** `cargo.js` turns a crate's contents into kilograms, which
  `parts.js` adds to the ship's mass. Heavier cargo climbs less.
- **Fin and rudder.** A fin bleeds off sideways drift. Rudder authority scales
  with the apparent airflow over the control surface, so a fast or windward ship
  answers the helm fully and a near-stationary one only weakly.
- **Energy.** With a power store fitted, engines draw charge and go dead when it
  empties; a generator burns fuel to recharge the store. With no store, engines
  are unlimited, exactly as before.
- **Altitude trim.** When the pilot sets a hold altitude, the ship seeks it,
  rate-limited by the climb rate and clamped to the flight band and the available
  lift.
- **Mooring.** A slow ship in a dock's berth (within its radius and 4 m of its
  height) can moor and hold the berth until cast off. A refused attempt changes
  nothing.
- **Dock contact.** Each dock carries a contact sensor: a 1 m sphere at the dock
  point. Every tick, `step()` tests the hull's collider spheres against it, right
  after the island collision. The sensor never pushes the hull out, so a ship can
  sit in its berth. A contact that begins faster than 1 m/s strikes the part
  driven hardest into the dock and shows on `ship.impact`, as an island strike
  does. Health is lost only above 3 m/s. One contact episode strikes once. The
  episode lasts while the hull touches the dock or sits in its berth, and ends
  after 30 ticks clear of both. Mooring opens an episode, so casting off is not a
  new strike. A moored ship is never struck. Known limit: the strike speed is the
  closing speed on the first tick of contact, so a grazing first touch counts as
  a gentle one.
- **Helm loss.** When a custom hull's helm tile breaks away under the pilot,
  the pilot leaves the helm. The sim sets them down on the dock's island at
  `dockLanding(dock)` for the nearest dock: the first point toward the island's
  centre with a metre of island top all around. With no landing, they go to the
  nearest deck square on the ship. With neither, they keep their pose and fall
  under normal physics.
- **Breakaway.** A part driven to zero health detaches as a free body that
  inherits the hull's velocity at its location, and a rope anchored to it is
  released.

The pure maths for these models live in the helper modules listed in
[Architecture](architecture.md), which is what lets each one be tested on its
own.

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

`src/trace.js` now replays a recorded per-tick movement trace through the same fixed-step accumulator. `test/trace.test.js` proves that it ends at the same pose at 30, 60 and 120 FPS. The harness does not yet record out-of-band actions such as helm toggles, grapple attach or refit; that broader command contract remains planned.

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

`npm run check` runs Biome (`biome check src test bench`) and then the tests
(`node --test`). Both must pass. The suite stands at 165 tests at head
`f9410f4`, up from 101 at `91203a2` as rounds 2 to 9 added the material, lift,
sail, cargo, fin, energy, altitude-trim, mooring and breakaway models and their
tests. The count grows with each feature; treat the live `node --test` summary
as the current figure. Continuous integration runs the same `npm run check` on
every push and pull request (`.github/workflows/check.yml`) and also confirms the
vendored Three.js files match the installed package.
