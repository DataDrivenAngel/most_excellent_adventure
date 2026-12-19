# Architecture

[Development boundaries](boundaries.md) define the data contracts and concurrent file ownership for Phase 2 and Phase 4. [ADR 0001](adr/0001-physics-engine.md) records the accepted physics-engine decision, with adoption deferred.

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

The simulation is a core module (`src/sim.js`) plus a ring of pure helper
modules it imports. The helpers hold the physics and formatting maths with no
DOM, renderer or wall clock, so `node --test` can cover each one on its own. The
browser side reads the simulation state and draws it.

### Core simulation (headless)

- `src/sim.js` — the fixed-step world. `createState()` builds the state;
  `step(state, input)` advances it one tick. It covers player movement and
  jumping, the grapple rope (`attach`, `constrain`), ladder climbing and
  deck-ledge climbing (`climbLadder`, `grabLedge`), the helm (`toggleHelm`),
  mooring at a dock or an island's shore (`mooringCheck`, `moor`, `unmoor`),
  and passenger contact with the moving deck. Each tick it folds in lift, sail
  aerodynamics, fins, energy draw and the altitude hold, which manual lift
  overrides and the lift limit binds, casts a moored ship off when the pilot
  gives a new thrust or lift command, and sheds a broken placed part as free
  debris.
- `src/debris.js` — free debris. `spawnDebris` turns a detached part into a plain
  body and `stepDebris` moves every body one tick: gravity, a terminal speed,
  landing on island tops, a cap, a lifetime and a kill plane. Debris does not
  touch the ship, the player or other debris and deals no damage.
- `src/contact.js` — ship-against-island collision. It approximates ship parts as
  overlapping spheres and islands as triangle sets. `collide(ship)` resolves the
  deepest overlap and returns the struck part and impact speed. For the shore
  mooring check, `liveColliders(ship)` skips spheres whose part is gone,
  `hullCircles` places them through the pose as seen from above, and
  `circlesGap` gives the horizontal gap from them to a point. `hullReach(parts)`
  bounds how far the parts' spheres reach from the ship origin, so the dock
  sensor and the shore check can skip what is out of reach.
- `src/worldgen.js` — the seeded island layout: `cellOf`, `cellIslands` and
  `islandsNear` return plain island descriptors from a world seed. Not wired
  into the game yet ([world generation](../plans/world-generation.md)).
- `src/worldshape.js` — the generated island body as plain data, built bit for
  bit alike on every engine from a sine table: `islandShape` (vertices from a
  descriptor), `shapeTriangles` (the closed body's faces), `shapeGroundAt` and
  `shapeCeilingAt` (top and underside heights). Every function accepts any
  argument and gives `null` or `[]` for a malformed one. Not wired into the
  game yet.
- `src/terrain.js` — island geometry and docks. It builds the four islands
  procedurally and exposes `groundAt(x, z)` (top height) and `ceilingAt(x, z)`
  (underside height). It also holds the `docks` list, `nearestDock(x, z)` and
  `dockLanding(dock)`, solid ground near a dock for setting a player down.
- `src/hull.js` — the part catalog, engine table, materials, grid coordinates and
  socket rules. It carries the wood and metal `materials` and the mass helpers
  (`massOf`, `materialOf`). Shared by the builder, physics and rendering.
- `src/parts.js` — mass and handling. `starter()`, `stats(parts)` (mass, thrust,
  turn, drag, climb, and loaded cargo mass) and `damage()`, which scales impact
  loss by the struck part's material durability.
- `src/blueprint.js` — the saved design format and its validation rules. It
  carries each part's build material through a save and restore.

### Pure physics helpers (headless)

- `src/lift.js` — lift-capacity maths. `liftCapacity`, `loadWeight`,
  `remainingLift` and `withinLiftLimit` decide whether the fitted lift pods hold
  the ship's weight.
- `src/aero.js` — sail aerodynamics. The steady `WIND`, `apparentWind`,
  `apparentWindAt` (the wind at a mount on a turning ship), `apparentSpeed`,
  `angleOfAttack`, `sailLift` and `sailDrag` in the horizontal plane.
- `src/cargo.js` — cargo-mass maths. `crateMass`, `totalCargoMass` and
  `crateWithinCapacity` turn crate contents into kilograms.
- `src/sail-trials.js` — sail-trial maths: `leeway`, `speedMadeGood` toward a
  buoy, and `compareSailPlacements` to rank two sail placements in one wind.
- `src/lift-readout.js` — the builder's remaining-lift summary (`liftStatus`),
  bridging `lift.js`, `hull.js` and `parts.js`.
- `src/gauges.js` — HUD gauge and hold-readout maths (`gaugeFill`,
  `formatHold`).
- `src/hud-format.js` — helm-HUD formatting (`headingToCompass`,
  `formatVerticalSpeed`).
- `src/impact-label.js` — the island-strike HUD text (`impactLabel`), read from
  the plain fields of `ship.impact`, so it still works after the part breaks
  away.
- `src/moor-prompt.js` — the moor and cast-off guide line and the touch button
  label (`mooringPrompt`, `mooringButton`), read from `mooringCheck`.
- `src/founder.js` — the founder and recovery constants (`FOUNDER_SINK`,
  `FOUNDER_DELAY`, `RECOVERED_SHOW`) and the guide-line text for a lost or
  recovered ship (`founderLabel`). `sim.js` applies the rule.
- `src/windsock.js` — the windsock pose (`windsockPose`) from a wind vector, and
  `mastWindsockPose`, the pose in the ship's frame for the apparent wind at the
  sock's mount (`SOCK_MOUNT`).
- `src/trace.js` — replays a recorded per-tick movement trace through the
  fixed-step accumulator.
- `src/ui-input.js` — numeric-boundary sanitisers for the builder
  (`cleanMaterial`, `cleanQty`).
- `src/targeting.js` — the grapple target for this frame (`chooseTarget`): a
  ring aimed at within `AIM_CONE_DEGREES` (`inAim`), else the surface under the
  reticle, kept pure so it is testable.
- `src/grapple-candidates.js` — measures each grapple ring for `targeting.js`
  (world-space reach, input direction, frustum and line of sight) and decides
  whether a target is still valid before the grapple fires at it
  (`isTargetValid`).
- `src/grapple-controls.js` — what a grapple or primary button press does
  (`grappleAction`: attach, switch, release, reel in) and the Toggle/Hold
  setting. Client only; the sim never sees the setting.
- `src/grapple-shot.js` — the grapple hook's flight, for drawing only: how far
  along the hook is (`shotProgress`, at `HOOK_SPEED` within `MIN_FLIGHT` and
  `MAX_FLIGHT`), the cord from the hand to the flying hook (`shotRope`) and
  the settled rope with its sag (`settledRope`). Plain numbers; the caller
  passes the time since the shot began. The sim never sees it.

### Rendering and UI side (browser)

- `src/game.js` — the entry point. It sets up the WebGL renderer, camera, lights
  and input, adds the scenery and the buoy once at load, gathers input into a
  plain object, calls `step`, then reads the state and updates the meshes,
  camera, HUD, charge gauges and helm readout. The readout's leeway and VMG
  come from `leeway` and `speedMadeGood` in `src/sail-trials.js`.
- `src/ship.js`, `src/blocks.js` — ship and part meshes (including metal, crate,
  lift-pod and energy-part meshes).
- `src/debris-view.js` — one tumbling box per debris body. A pure `reconcile`
  step picks the meshes to add, move and remove; it never writes to state.
- `src/mooring-layout.js` — pure mooring layout: `dockPost(i)` gives a spot on
  each dock's island just inside the rim (the sim's dock anchor and the lamp's
  place), `shoreAnchors(x, z, y)` finds each island's tie point on its shore
  from its geometry, and `mooringLine(state)` gives the line from the moored
  hull's nearest tie point (skipping any tucked under an island) to the island
  top's point nearest the berth, `ANCHOR_LIFT` above the ground: a shore
  berth's stored anchor, or for a dock berth the same rule worked out from the
  berth position. `ropePoints(line)` gives the points the rope is drawn
  through, kept above the ground but its end, and `anchorPose(line)` the
  anchor's heading and its pitch to the ground, as plain numbers.
- `src/mooring-view.js` — a lamp on the ground by each dock, a berth circle per
  dock while the ship is free, and while it is moored the mooring rope and a
  small anchor (a shank, a stock and two flukes) lying at its end. Read-only;
  no colliders, no drop animation.
- `src/grapple-view.js` — the grapple cord and a small hook. A new grapple
  rope, or a switch to an anchor the grapple button would not call the same one
  (`sameAnchor`), fires the hook from the hand on the sim clock
  (`state.time`), so a paused game freezes it. In flight the cord runs from
  the hand to the hook; once landed the hook rests on the anchor and the cord
  sags as it always has. `launcher` gives the hand point (the glove in first
  person, the arm in third) in one reused vector. `render` in `game.js` calls
  `update` once per frame, and `hide` in the refit preview; `hide` keeps the
  shot, so a landed rope stays landed when the preview closes, and only a
  frame with no rope forgets it. A clock that runs backwards keeps the rope
  landed, and a non-finite point hides the view for that frame. Read-only;
  the sim's grapple rope starts pulling at once. It is separate from the
  mooring rope in `mooring-view.js`.
- `src/buoy.js` — the one fixed navigation buoy: its position `BUOY`, which
  `game.js` passes to `speedMadeGood` for the VMG readout, and `buoyParts()`,
  the drawn mark as plain data (banded float, staff, ball top mark, line and
  balloon). Pure; no collider and no sim state.
- `src/buoy-view.js` — `makeBuoyView()` builds the buoy once: a group at
  `BUOY` with one mesh per part from `buoyParts()`. Read-only; no colliders.
- `src/sky.js`, `src/meadow.js`, `src/ruins.js` — sky, vegetation and the watch
  stations with inscriptions.
- `src/pilot.js`, `src/hands.js` — the character and first-person hands.
- `src/refit.js` — the paused build and refit screen.
- `src/builder.js` — the build-grid editor UI (material selector, crate loadout,
  lift readout). It delegates its maths to `hull.js`, `lift-readout.js` and
  `ui-input.js`.
- `src/designs.js` — named saved designs in browser storage.
- `src/wind.js` — wind sound, the mast pennant and the windsock mesh (posed by
  `windsock.js`).
- `src/touch.js` — touch controls. `src/shapes.js` — shared geometry helpers.
- `src/diagnostics.js`, `src/playground.js` — the development-only playground.

## Data flow per frame

Building a design flows one way: the builder edits a `parts` record, `hull.js`
validates each placement, `parts.js` turns the record into mass and handling
stats, and `sim.js` reads those stats to fly the ship. The renderer draws the
same `parts` record as meshes.

1. `game.js` reads keyboard, mouse or touch and builds a plain input object
   (`x`, `z`, `jump`, `sprint`, `thrust`, `steer`, `lift`, `reel`).
2. It calls `step(state, input)` on a fixed 60 Hz clock, decoupled from the render
   rate. One render frame may advance several ticks or none.
3. `step` advances the ship and player, runs `collide` against the islands, and
   writes the new poses and ship fields into `state`.
4. `game.js` reads `state.ship` and `state.player` and updates the meshes,
   camera, HUD and gauges, then renders.

Some pilot actions are out-of-band: the key handlers in `game.js` set
`ship.sailTrim` and `ship.reef` through `trimSail` and `reefSail`, moor and
cast off through `moor` and `unmoor` (the touch Moor / Cast off button runs the
same G key path), repair a
part through `repairPart`, and set the altitude hold through `setAltitudeTarget`
(clamped to the flight band; a non-finite value switches the hold off), rather
than passing them through the `step` input object. A cast-off by thrust or lift
at the helm is not out-of-band: `step` decides it. Other actions change state
outside `step` too: taking the helm (key and button), grapple attach and rope
release, `climbLadder` and `grabLedge`, the yard refit through `install`, and
the ambient wind. The [netcode handoff](netcode-handoff.md) lists every such
write. The simulation never imports `game.js` or the renderer. Input always
flows in as plain data. State flows out as JavaScript objects. The ship's `pos`,
`vel` and `wind`, the player's `pos`, `vel` and `run`, and a climb's `from` (and
a ledge climb's `landing`) are Three.js `Vector3`s. The berth `ship.moored`, the
debris bodies, `ship.impact` and `ship.dockContact` are plain data:
numbers, strings, booleans and null.

## Cross-cutting boundaries

The earlier cross-cutting gaps are now closed. The island-underside traversal
gap is fixed (`ceilingAt` blocks a character climbing through an island from
below). Helm and reel commands are clamped and sanitised in `sanitizeCommand`
before anything consumes them. Lift capacity is wired into flight, and a part's
build material is carried through stats, collision damage and saved blueprints.

One gap remains: the movement trace in `src/trace.js` records per-tick movement
but not out-of-band actions such as helm toggles, grapple attach or a refit, so
that broader command contract is still planned. See
[Development boundaries](boundaries.md) for ownership and integration order.
