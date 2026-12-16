# Backlog • First voyage

[Development roadmap](20261214.md) · [Hull construction](modular-hull.md) · [Sky games research](sky-games-research.md) · [Vision](../docs/vision.md)

**Goal** — Two browsers complete a voyage together. The roadmap defers world expansion until then, so this backlog covers the three milestones that reach it. Each item names an open roadmap item. Nothing here adds islands, regions or systems outside the roadmap.

**First target** — Milestone 1, the solo round trip, approved by the CEO. It turns the roadmap's longer-term goal into a single-player test under powered flight: fly to a dock, change the design, and feel the difference on the way home. Later milestones reuse its docks, trial record and trace. Hector has not yet confirmed the milestone order.

Status reflects `hector/autonomous-development` at `bdac83b`.

## Why docks come first

Nine open roadmap items in Phases 0 to 10 need a dock, and Phase 13 needs starter docks. The Phase 4 and Phase 9 pass tests both end with docking. Without a dock there is no voyage to replicate, no place to moor for a refit and no fixed start for a repeatable trace. Powered flight already works, and the lift limit is a rule on total weight, so this milestone does not depend on the physics engine.

## Priorities and status

- **P0** — Required for the milestone's pass test.
- **P1** — Makes the pass test readable or fair. Do it in the same milestone if time allows.
- **P2** — Useful, but may move to the next milestone.

Status values: **Open**, **Math only** (pure module and tests, not applied in `src/sim.js` or shown in the game), **In review** (feature branch, not merged), **Done**.

## Milestone 1 — Solo round trip

| Pri | Item | Roadmap | Status |
| --- | --- | --- | --- |
| P0 | Record a golden ship-motion trace before the physics stream changes `sim.js`. Replay it at 30 and 120 render frames per second. | Phase 0 | On-foot traces done (`src/trace.js`). Ship trace open, owned by QA. |
| P0 | Display a meter grid and two docks: a home dock near spawn and a destination dock on an existing island. | Phases 0 and 10 | Open |
| P0 | Add a low-speed mooring action near the dock. | Phase 3 | Open. Mooring changes `sim.js`, so it goes through the physics stream. |
| P0 | Return to build mode while moored. | Phase 3 | Open |
| P0 | Add a lift module with a maximum upward force. | Phase 2 | Math only (`src/lift.js`) |
| P0 | Display remaining lift capacity in the builder. | Phase 2 | Open |
| P0 | Launch a custom hull and enforce its lift limit. | Phase 2 | Open |
| P0 | Add a cargo crate whose contents contribute mass. | Phase 5 | Math only (`src/cargo.js`) |
| P1 | Record time and docking speed for each trial. | Phase 4, used here for powered trials | Open |
| P1 | Show heading and vertical speed. | Phase 3 | Open |
| P1 | Adjust target altitude within available lift. | Phase 3 | Open |
| P1 | Attribute a dock impact to the struck part. | Phase 5 | Open |
| P1 | Verify that spreading ballast increases rotational inertia. | Phase 2 | In review (`hector/physics-inertia-test`, test only) |
| P2 | Compare wood and metal panels by mass and durability. | Phase 5 | Math only (`materials` in `src/hull.js`). No builder control. |
| P2 | Compare available lift and loaded weight before committing a refit. | Phase 5 | Open |
| P2 | Fall back to a dock if the custom hull's helm tile is lost. | Phase 6 | Open |

**Pass when** a player launches Skylark from the home dock, moors at the destination dock below a set speed, loads cargo and refits, then flies home. The trial record shows a measurable change in time or climb rate. Overloading the ship blocks launch or makes it descend. A recorded helm trace of the outbound trip ends at the same pose at 30 and 120 frames per second.

This also meets the Phase 3 pass test if the player docks after a centered and an offset thruster run.

Cargo items stay as mass only. Gathering and inventory belong to Phase 10.

## Milestone 2 — Sail home, and two tabs see one ship

Two independent streams that share only the sim step interface. Both use the Milestone 1 docks and route.

**Stream A: sailing (Phase 4)**

| Pri | Item | Status |
| --- | --- | --- |
| P0 | Drive a windsock from a constant wind vector in the simulation. | Math only. `WIND` is in `src/aero.js`. No windsock. |
| P0 | Show apparent wind using air velocity relative to the sail mount. | Math only (`apparentWind`). Not displayed. |
| P0 | Let the pilot trim the sail. | Open. `angleOfAttack` uses the heading as the sail chord, so trim needs a chord angle input. |
| P0 | Apply sail lift and drag at the sail center using angle of attack. | Math only (`sailLift`, `sailDrag`). Applying the force goes through the physics stream. |
| P0 | Add a fin to resist sideways drift. | Open |
| P0 | Make rudder authority depend on airflow. | Open |
| P1 | Let the pilot reef the sail to reduce force. | Open |
| P1 | Show leeway and speed toward a selected buoy. | Open |

**Pass when** the Phase 4 test passes between the Milestone 1 docks. The pilot removes both engines in the shipyard, sails downwind, tacks back upwind and docks. Two sail placements are compared in identical wind using the trial record.

Without the fin and trim the craft cannot tack upwind. Treat them as part of the sail force work, not as polish.

**Stream B: transport spike (Phase 8, first half)**

| Pri | Item | Status |
| --- | --- | --- |
| P0 | Record the Breakout source revision and licence (Phase 0). | Open |
| P0 | Compare the step interface with Breakout (Phase 0). | Open. Lead Engineer is auditing. |
| P0 | Port the shared HTTP and WebSocket listener, heartbeat and dead connection cleanup. | Open |
| P0 | Replace match rotation with one persistent test session. | Open |
| P0 | Adapt the authoritative tick loop to step the ship fixture. | Open |
| P0 | Send a full blueprint and current pose on join. Stream tick-stamped transforms and velocities. | Open |
| P1 | Adapt Breakout's interpolation buffer to positions and quaternion rotations. | Open |
| P1 | Reuse its connection indicator and latency diagnostics. | Open |

**Pass when** two tabs on one machine show the same ship making the same turn, driven by a replayed trace on the server.

Security's validation checklist must be met before Stream B merges. ADR question 3, server reconciliation, must be decided before Stream B starts. Rapier rigid bodies join only when rigid-body features need them and the owner approves.

## Milestone 3 — Two-browser voyage

Finishes Phase 8 and reaches the Phase 9 core milestone.

| Pri | Item | Roadmap | Status |
| --- | --- | --- | --- |
| P0 | Accept sequenced helm inputs only from the current pilot. | Phase 8 | Open |
| P0 | Adapt local prediction to helm response and reconcile against acknowledged inputs. | Phase 8 | Open |
| P0 | Reuse reconnect and seat reclaim logic. Expire stale helm control. | Phase 8 | Open |
| P0 | Adapt connection records to stable crew identities. | Phase 8 | Open |
| P0 | Replicate deck contact using ship ID and local position. | Phase 9 | Open |
| P0 | Transfer helm control between crew members. | Phase 9 | Open |
| P0 | Grant one crew member permission to edit while moored. Validate each build command against the server's blueprint revision. Broadcast accepted changes once per edit. | Phase 9 | Open |
| P0 | Validate grapple reach and anchor IDs on the server. | Phase 9 | Open |
| P0 | Add a ledge climb onto the deck. | Phase 7, needed to recover a crew member overboard | Open |
| P1 | Recover a stale revision with a fresh blueprint. | Phase 9 | Open |
| P1 | Test late join during a turn. | Phase 9 | Open |
| P1 | Replay the voyage with 150 ms round-trip latency and jitter. Log tick cost, correction distance and bytes per player. | Phase 9 | Open |
| P2 | Replicate breakage and repair events. | Phase 9 | Open |

**Pass when** the Phase 9 core milestone passes on the Milestone 1 route: two players build together, swap pilot duties, recover a crew member overboard, dock and refit, then repeat after a reconnect.

## Not before Milestone 3 passes

- Phase 10 resources, crafting, salvage and schematics. The destination dock is the only Phase 10 item pulled forward.
- Phase 11 persistence and PostgreSQL.
- Phases 12 to 14: new islands, regions, storms, trading, outposts and scale tests.
- Ideas from the [research](sky-games-research.md) that are not on the roadmap: gliders, wingsuits, combat and creatures.

## Stream plan

At most four code streams run at once. Only the physics stream edits `src/sim.js`.

| Milestone | Streams |
| --- | --- |
| 1 | QA golden ship trace. Physics: the foundation refactor, then lift, cargo and mooring in `sim.js`. Docks: geometry, collision and the meter grid, kept out of `sim.js`. Builder: lift readout and launch check. |
| 2 | Sailing (force through the physics stream, windsock and readouts in `game.js`) and the transport spike in parallel. |
| 3 | Authority and prediction, then shared construction and deck replication. The ledge climb can run alongside. |
