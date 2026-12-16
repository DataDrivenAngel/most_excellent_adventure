# Architecture

[Development boundaries](boundaries.md) define the data contracts and concurrent file ownership for Phase 2 and Phase 4. [ADR 0001](adr/0001-physics-engine.md) records the proposed physics-engine decision.

The game is static client-side files. There is no build step and no server yet.
`index.html` loads `src/game.js`, which runs the browser and drives a headless
simulation. The two halves are kept apart so the physics can run and be tested
without a browser.

## Simulation and rendering split

The code splits along which Three.js build it imports.

- **Simulation (headless).** Imports only `vendor/three.core.min.js`, the vector
  math build. No renderer, no DOM, no wall clock, no browser input. Runs in Node.
- **Rendering and UI (browser).** Imports `vendor/three.module.min.js`, the full
  renderer. Reads simulation state and draws it. Runs only in a browser.

`src/sim.js` states this rule at the top of the file: meters, seconds, Y up, and
no renderer, wall clock or browser input in the module.

## Module map

Simulation side (headless, testable in Node):

- `src/sim.js` — the fixed-step world. `createState()` builds the state; `step(state, input)`
  advances it one tick. Covers player movement, jumping, the grapple rope
  (`attach`, `constrain`), ladder climbing, the helm, and passenger contact with
  the moving deck.
- `src/contact.js` — ship-against-island collision. Approximates ship parts as
  overlapping spheres and islands as triangle sets. `collide(ship)` resolves the
  deepest overlap and returns the struck part and impact speed.
- `src/terrain.js` — island geometry. Builds the four islands procedurally and
  exposes `groundAt(x, z)`, a downward ray that returns the island top height.
- `src/hull.js` — the part catalog, engine table, grid coordinates and socket
  rules. Shared by the builder, physics and rendering.
- `src/parts.js` — mass and handling. `starter()`, `stats(parts)` (mass, thrust,
  turn, drag, climb) and `damage()`.
- `src/blueprint.js` — the saved design format and its validation rules.
- `src/builder.js` — the build-grid editor logic (placement, connectivity, undo).
- `src/designs.js` — named saved designs in browser storage.

Rendering and UI side (browser):

- `src/game.js` — the entry point. Sets up the WebGL renderer, camera, lights and
  input, gathers input into a plain object, calls `step`, then reads the state and
  updates meshes and camera.
- `src/ship.js`, `src/blocks.js`, `src/hull.js` — ship and part meshes.
- `src/sky.js`, `src/meadow.js`, `src/ruins.js` — sky, vegetation and the watch
  stations with inscriptions.
- `src/pilot.js`, `src/hands.js` — the character and first-person hands.
- `src/refit.js` — the paused build and refit screen.
- `src/touch.js` — touch controls. `src/wind.js` — wind sound and animation.
- `src/shapes.js` — shared geometry helpers.

## Data flow per frame

1. `game.js` reads keyboard, mouse or touch and builds a plain input object
   (`x`, `z`, `jump`, `thrust`, `steer`, `lift`, `reel`).
2. It calls `step(state, input)` on a fixed 60 Hz clock, decoupled from the render
   rate. One render frame may advance several ticks or none.
3. `step` advances the ship and player, runs `collide` against the islands, and
   writes the new poses into `state`.
4. `game.js` reads `state.ship` and `state.player` and updates the meshes and
   camera, then renders.

The simulation never imports `game.js` or the renderer. Input always flows in as
plain data, and state always flows out as plain data.

## Cross-cutting boundaries

The island-underside traversal gap is fixed: `ceilingAt` now blocks a character climbing through an island from below. Current cross-cutting gaps include out-of-band actions that are absent from movement traces, unclamped helm and reel commands, lift capacity that is not wired into flight, and blueprint version 1 omitting the runtime `material` field. See [Development boundaries](boundaries.md) for ownership and integration order.
