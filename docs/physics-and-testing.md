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
  loaded weight. Enough lift lets the pilot climb, hold or descend. The lift
  limit is applied after the controller, so it binds the altitude hold and the
  pilot alike: an overloaded hull sinks at no less than the deficit rate and can
  never gain altitude. A commanded descent may sink faster. A hull with no pods
  keeps the original hover behaviour and has no lift limit. A pod at zero health
  breaks away, so a hull that loses its last pod returns to that free hover.
- **Sail aerodynamics.** With a set wind and a raised mast, `aero.js` computes the
  apparent wind, angle of attack, lift and drag. `sim.js` splits the force into
  drive along the heading and leeway across it; the keel resists most of the
  leeway. Trim offsets the sail chord and reef scales its working area. Known
  limits: the sail force uses the apparent wind at the hull's centre, not at the
  sail, acts at the centre with no turning moment, and never reads where the
  sail stands. The sail area is a constant 12 m².
- **Windsock.** The sock on the mast shows the apparent wind at its mount:
  `apparentWindAt` takes the hull's velocity and the turn rate times the mount's
  offset off the true wind. It shows the true wind at rest, goes limp running
  at wind speed. On a beat the apparent wind draws forward, so the sock streams
  further aft. Bank and roll are left out. The
  renderer only reads the pose.
- **Cargo mass.** `cargo.js` turns a crate's contents into kilograms, which
  `parts.js` adds to the ship's mass. Heavier cargo climbs less.
- **Fin and rudder.** A fin bleeds off sideways drift. Rudder authority scales
  with the apparent airflow over the control surface, so a fast or windward ship
  answers the helm fully and a near-stationary one keeps 78% authority.
- **Energy.** With a power store fitted, engines draw charge and go dead when it
  empties; a generator burns fuel to recharge the store. With no store, engines
  are unlimited, exactly as before.
- **Altitude hold.** When the pilot sets a hold altitude, the ship seeks it at up
  to the climb rate, within the -12 m to 12 m flight band and the lift limit. A
  lift command with magnitude larger than 0.05 always flies the ship by hand,
  exactly as with the hold off. While the pilot does that, the hold target
  follows the ship, so on release the hold re-captures where the ship is.
  Altitude never changes by more than the climb rate in one tick.
  `setAltitudeTarget` clamps a target to the band and switches the hold off for
  a non-finite value; `fly` re-checks the stored target each tick.
  `ship.altitudeManual` is true while a lift command overrides the hold, and
  false while moored.
- **Mooring.** `mooringCheck(state)` is the one mooring rule. A slow ship (at
  most 3 m/s, `MOOR_MAX_SPEED`, which is `HARMLESS_SPEED` in `parts.js`, the
  speed below which a contact costs no health) in a dock's berth (within its
  radius and 4 m of its height) may moor; otherwise the check names the first
  failed limit as its reason (`"moored"`, `"foundered"`, `"invalid"`,
  `"no-dock"`, `"far"`, `"height"` or `"fast"`). `moor` decides through it, and
  the guide line and the touch button read it. A refused attempt changes
  nothing. A moored ship holds the berth until G casts off, or until the pilot
  at a working helm gives thrust or lift past the 0.05 deadband: `step` then
  calls `unmoor` before that tick's flight. Steering alone stays moored. A
  founder also ends the mooring, and a ship whose root part is at 0 never casts
  off from the helm. Only a new command casts off: a successful moor clears
  `ship.castOffArmed`, and a moored tick with a neutral helm or nobody at it,
  or taking the helm, sets it again.
- **Shore mooring.** Outside every dock's berth, a ship can moor at the
  nearest island shore instead, but only beside an island: when the ship's
  origin is inside any island's rim polygon (over a top, by a crossing count
  on the rim's corners, exact on the wedge seams) no shore is offered, and the
  check gives the reason a ship out of reach gets. A bow or a wing reaching
  over the rim is fine. For each island, `shoreAnchors` takes the rim
  point nearest the ship (kept off the wedge seams, as a dock post is) and the
  ground 1 m inland of it; the island whose rim point is nearest the hull's
  collider spheres (`circlesGap`) is the shore, so a ship in a channel ties to
  the shore it lies beside. It is in reach when that gap is at most
  `SHORE_REACH`, 6 m: about the starter's beam (its engine spheres reach 3.02 m
  to each side, 6.04 m in all), so a ship can lie a hull's width off the rim
  but cannot tie up across a wider channel. The check runs every frame, so it
  skips any island whose rim cannot be in reach, by bounding radii taken from
  the island's corners and the parts alone, and builds the hull's colliders
  only when some island is left; over a top it does no hull work. The result
  is the same as without the skips. The height (4 m from the ground at the
  anchor) and speed limits are the dock's. A dock in reach always wins. A
  shore moor holds the pose on the same path as a dock, opens no dock contact
  episode, records no docking speed and leaves `ship.lastDock`, so a founder
  at a shore recovers at the last dock (`test/shore-founder.test.js`); it
  stops a running trial with no result, and casting off from a shore starts
  no trial. Only docks start and finish trials. Repair and the Shipyard need a
  dock: `atDock` is true only for a berth of kind `"dock"` or one with no kind
  (saved before shores), never for a shore or any other kind, and dock repair
  (H), its guide line and the Shipyard opened off deck ask it
  (`test/at-dock.test.js`). Tests: every island at eight bearings (a scripted
  1.5 m/s approach, then 600 ticks moored in the wind with no overlap and no
  health lost), the refusals, a dock winning, the shared cast-off cases, trials,
  a JSON round trip, a legacy berth with no kind, and determinism
  (`test/shore-mooring.test.js`).
- **Dock contact.** Each dock carries a contact sensor: a 1 m sphere at the dock
  point. Every tick, `step()` tests the hull's collider spheres against it, right
  after the island collision. The sensor never pushes the hull out, so a ship can
  sit in its berth. Each tick, the touching sphere driven hardest into the dock
  is the hit. The first hit faster than 1 m/s strikes that part and shows on
  `ship.impact`, as an island strike does, with `dock` set to the dock's index.
  Health is lost only above 3 m/s. One contact episode is one strike, sized by
  the episode's peak closing speed: when a later tick drives a part in harder,
  the strike is raised to that speed and the part loses only the extra health.
  So a graze that opens the episode cannot hide the ram that follows, and
  jitter adds nothing. While the peak rises, health can drop on more than one
  tick of the same strike, and `ship.impact.health` follows the part each time.
  Each raise is paid by the part that made it, even when that is not the part
  struck first. A raise charges that part its own material's loss at the new
  peak minus its loss at the old peak. So the episode's total equals the loss at
  its peak only when every part it struck is the same material. A part a dock
  strike breaks detaches as debris like any other. The episode lasts while the
  hull touches the dock or sits in its berth, and ends after 30 ticks clear of
  both. A moored ship is never struck.
- **Berth hold.** Mooring opens an episode that never strikes, so casting off
  and leaving under full power costs nothing. This is on purpose for now, and it
  has a cost: a ship that casts off, stays in the berth and rams the dock takes
  no dock damage until it has left the berth for 30 ticks. A test pins this, so
  changing it is a deliberate choice. Real dock colliders and berth geometry are
  follow-up work. A shore berth opens no episode, so a ship that casts off from
  a shore beside a dock and passes through the dock's sensor can strike it: of
  9,404 such cast-offs within 10 m of a dock (full thrust or lift either way,
  120 ticks each), 1,726 lost health to a dock strike. This is a known limit,
  not a change from before shores.
- **Helm loss.** When a custom hull's helm tile breaks away under the pilot,
  the pilot leaves the helm. The sim sets them down on the dock's island at
  `dockLanding(dock)` for the nearest dock: the first point toward the island's
  centre with 1.5 m of island top all around. With no landing, they go to the
  nearest deck square on the ship. With neither, they keep their pose and fall
  under normal physics. Nobody flies the altitude by hand after that:
  `altitudeManual` turns false, and a hold keeps its target, so the ship holds
  that altitude unpiloted.
- **Deep fall.** A player more than 30 m below the deck respawns at the helm
  station. A custom hull whose helm is gone has no station, so it uses the same
  recovery as a helm loss: the player is set down on the landing of the dock
  nearest their ship, which need not be the island they fell from. Grounded is
  never set over empty air. The practice island is small: a player who walks
  off its edge is put back once per fall and stands again.
- **Breakaway.** A placed part driven to zero health detaches as a free body
  that inherits the hull's velocity at its location. A rope anchored to it is
  released, and a ladder climb on it ends that tick.
- **Debris.** `debris.js` moves each free body once per tick with semi-implicit
  Euler: a constant gravity of 22 m/s² (the player's fast-fall gravity; the
  player uses 16 m/s² until falling faster than 5 m/s) and the player's terminal
  fall speed of 24 m/s. Horizontal velocity stays as inherited. A body that
  crosses an island top from above lands and rests there. A body that would
  enter the rock from the side or below loses its horizontal speed and any climb
  and drops down the cliff. A body that starts inside the rock (shed while the
  hull is pressed into a cliff) falls out through the underside and never rests
  inside or on top. Contact is checked at the end of each tick, so a body could
  skip a sliver of rock thinner than one tick of travel. Bounds: 32 live bodies
  (the oldest goes first), a 1200-tick lifetime and a kill plane at y = -40 m,
  so a tick costs at most O(32). Debris does not collide with the ship, the
  player or other debris and deals no damage, on purpose: that keeps the cost
  bounded, rules out chain reactions and keeps the authoritative state small.
  `test/debris.test.js` checks the fall against the closed-form result. A placed
  part counts as broken when its health is not above 0 (including NaN or
  missing), and the root part `hull` never detaches, at any health. A root at 0
  founders the ship instead (see Founder).
- **Bad health.** Every reading of a part's health that feeds a number (thrust,
  drag, turn, lift, damage, the HUD and yard percentages) goes through
  `healthOf` in `hull.js`. A health that is not a finite number (NaN, Infinity,
  null, missing or a string such as `"50"`) counts as 0, so it breaks the part
  and never turns ship state into NaN. `test/bad-health.test.js` checks this on
  the starter and the wide example hull.
- **Founder.** When the root part `hull` (the starter's hull or a custom hull's
  root keel) is at 0 health, `step` founders the ship on that tick.
  `ship.foundered` becomes `{ since, dock }`: the time it foundered and the dock
  it will come back to. A foundered ship has lost all lift and control. Engines,
  sail drive, steering, lift commands and the altitude hold do nothing. The sail
  force uses trim 0 and full sail whatever trim and reef are set to, and the
  trim and reef keys (`trimSail`, `reefSail`) change nothing, so the sail is set
  as before once the ship is recovered. The
  pilot is put off the helm, the helm cannot be taken, `moor` refuses and
  `mooringCheck` reports `"foundered"`. A crosswind still pushes the ship
  sideways. In the lift-limit step of `fly()` its altitude falls at
  `FOUNDER_SINK` (5 m/s), faster than any shipped design climbs. The hover
  spring follows it with no bob, so the hull loses height on every tick. From
  dock height it reaches the altitude floor (-12 m) in about 3 s. A ship that
  lands on an island top stays there, foundered. A landing above 3 m/s damages
  the struck part like any strike. Players on the deck ride the fall and can
  jump or grapple off.
- **Recovery (a stopgap).** Recovery is a stopgap so that a run can go on. It is
  all in `recover()` in `sim.js`, so a later design can replace it. The ship is
  recovered `FOUNDER_DELAY` (6 s) after the founder, or on the tick after the
  hull reaches the altitude floor, whichever comes first. It is put in the berth
  of the dock it last moored at (`ship.lastDock`, set by a dock moor and left
  as it was by a shore moor, 0 at the start; a value that is not a dock index
  means dock 0), moored through `moor`, at rest, heading 0. It is a fresh berth:
  the cast-off is not armed, so keys held through the founder do not cast it
  off. Every part still fitted goes back to 100 health, as Repair all does.
  Parts that broke away stay lost. Power and fuel are refilled. Debris and the
  impact are cleared, the hold is off and the trial clock is reset.
  `ship.recoveredAt` records the time. A player on the deck or a ladder is put
  at the helm station, or on the nearest deck square of a hull without a helm. A
  player ashore stays where they are. A player in the air keeps falling, and the
  deep-fall rule sets them down. A climb ends. A player on the deck, at the helm
  or on a ladder loses any rope, even one fixed to an island. A rope to the ship
  always ends. A player ashore, or hanging in the air from a rope fixed to an
  island, keeps that rope and stays where they are. The guide line shows "Hull
  lost · sinking" while foundered and "Recovered at the dock · ship repaired"
  for `RECOVERED_SHOW` (3 s) after (`founderLabel`). The constants are in
  `src/founder.js`, and `test/founder.test.js` checks the rule.

The pure maths for these models live in the helper modules listed in
[Architecture](architecture.md), which is what lets each one be tested on its
own.

## Part health and performance

The direction set on 17 December 2026: different ship systems will affect the
ship in different ways as they are damaged, and a part at 0 breaks. The
hull will take damage and shed pieces, and at 0 the ship falls out of the sky.
Builder and UI changes for this are pinned for now.

Today these parts lose performance with health (`healthOf` in `src/parts.js`
and `src/lift.js`):

- **Engines.** Thrust is in proportion to health, so an engine at 0 gives none.
  Uneven starter engines pull the ship to one side.
- **Lift pods.** Lift capacity is in proportion to health.
- **Mast (starter) and sail (custom hull).** The turn rate falls to 60% of full
  at 0 health.
- **Hull and structure.** The starter's drag rises from 0.72 to 1.12 as its hull
  falls to 0. A custom hull's drag rises with the wear of its structural parts,
  weighted by mass. Engines and cargo do not count.
- **Root part.** At 0 the ship founders (see Founder above). Any other part at
  0 breaks away as debris.

Not built: fins, the helm, power stores, generators, fuel tanks and crates lose
no performance with health. They only add wear (on a custom hull) and break at
0. Hull pieces do not come off as the hull is damaged. Both are planned in the
[backlog](../plans/backlog.md).

## Determinism rules

- **Fixed time step.** One tick is `DT = 1 / 60` seconds. The simulation never
  reads the wall clock; `state.time` is a running sum of `DT`.
- **Inputs are plain data.** `step(state, input)` takes a plain object (`x`,
  `z`, `jump`, `sprint`, `thrust`, `steer`, `lift`, `reel`). No browser event or
  DOM reaches the simulation.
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

`.npmrc` already pins the public npm registry for this project, so the
`--registry` flag only repeats it.

`npm run check` runs Biome (`biome check src test bench`) and then the tests
(`node --test`). Both must pass. The suite grows with each feature, so this page
gives no count: run `node --test` and read the `tests` line of its summary.
Continuous integration runs the same `npm run check` on every push and pull
request (`.github/workflows/check.yml`) and also confirms the vendored Three.js
files match the installed package.
