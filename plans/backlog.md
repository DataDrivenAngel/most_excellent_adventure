# Backlog • First voyage

[Development roadmap](20261214.md) · [Hull construction](modular-hull.md) · [Sky games research](sky-games-research.md) · [Vision](../docs/vision.md) · [Module boundaries](../docs/boundaries.md)

**Goal** — Two browsers complete a voyage together. The roadmap defers world expansion until then, so this backlog covers the three milestones that reach it. Each item names an open roadmap item. Nothing here adds islands, regions or systems outside the roadmap.

**First target** — Milestone 1, the solo round trip, approved by the CEO. It turns the roadmap's longer-term goal into a single-player test under powered flight: fly to a dock, change the design, and feel the difference on the way home. Later milestones reuse its docks, trial record and trace. Hector has not yet confirmed the milestone order.

Status reflects `hector/autonomous-development` at `48b5344`.

## Why docks come first

Nine open roadmap items in Phases 0 to 10 need a dock, and Phase 13 needs starter docks. The Phase 4 and Phase 9 pass tests both end with docking. Without a dock there is no voyage to replicate, no place to moor for a refit and no fixed start for a repeatable trace. Powered flight already works, and the lift limit is a rule on total weight, so this milestone does not depend on the physics engine.

## Priorities and status

- **P0** — Required for the milestone's pass test.
- **P1** — Makes the pass test readable or fair. Do it in the same milestone if time allows.
- **P2** — Useful, but may move to the next milestone.

Status values: **Open**, **Math only** (pure module and tests, not applied in `src/sim.js` or shown in the game), **In review** (feature branch, not merged), **Done**. **Outside plan** marks work that the slice pipeline merged straight into `src/sim.js` or `src/game.js`, outside Stream A and [boundaries](../docs/boundaries.md). It works in play, but Stream A must move it behind the force and contact seams.

## Milestone 1 — Solo round trip

| Pri | Item | Roadmap | Status |
| --- | --- | --- | --- |
| P0 | Record a golden ship-motion trace before the physics stream changes `sim.js`. Replay it at 30 and 120 render frames per second. | Phase 0 | Done. `shipMotionTrace` in `src/trace.js` covers thrust, turning, banking, altitude and coasting. The game now starts with a steady wind, but the trace and the other headless tests start with zero wind, so they do not cover the default play state. A helm trace of the outbound trip is open. |
| P0 | Keep the idle starter ship in place under the steady wind. | Roadmap rule: keep the starter craft playable in every commit | Open. Found at `48b5344`: with nobody at the helm, the starter ship drifts downwind at 0.39 m/s, 23 m a minute and 115 m in five minutes, away from all four islands. A player who walks to the practice island loses the ship. Starting the ship moored at the home dock would fix it. Spawn is inside the home dock radius, so `moor` already succeeds there. |
| P0 | Extract `fly` into `src/flight.js` without changing behavior, and add the force seam for thrust, lift and sail. | Prerequisite in [boundaries](../docs/boundaries.md) | In review (`hector/sim-foundation`). PRs #11, #12 and #14 to #17 added lift, cargo, sail, mooring and ledge-climb code directly to `sim.js` before this extraction. |
| P0 | Display a meter grid and two docks: a home dock near spawn and a destination dock on an existing island. | Phases 0 and 10 | Partly done, outside plan. `docks` in `src/terrain.js` holds two berths: one at spawn and one off the far island at (30, 6). Each is a point and a 4 m radius only. Nothing marks either dock in the scene, so a player cannot find the destination. There is no meter grid and no dock collider. |
| P0 | Add a low-speed mooring action near the dock. | Phase 3 | Done, outside plan. G moors within 4 m of a dock below 2 m/s and casts off again. The ship snaps to a hard hold, with no mooring line. |
| P0 | Return to build mode while moored. | Phase 3 | Done, outside plan. The shipyard opens whenever the ship is moored. |
| P0 | Add a lift module with a maximum upward force. | Phase 2 | Partly done. Lift pods are in the catalog, and `fly` makes an overloaded ship descend. Ships without pods keep the old unlimited hover. The builder places Lift and Light lift pods. A fix for non-finite health is still unmerged on `hector/fix-lift-nan`. |
| P0 | Display remaining lift capacity in the builder. | Phase 2 | Done. The builder shows capacity against loaded weight and marks an overload (`src/lift-readout.js`). |
| P0 | Launch a custom hull and enforce its lift limit. | Phase 2 | Done. The builder warns about an overload and an overloaded ship sinks in flight. Apply stays allowed, so a player can feel the overload. |
| P0 | Add a cargo crate whose contents contribute mass. | Phase 5 | Done. The builder places a crate with set quantities of ore, timber and water, and the contents add to ship mass. Blueprints do not save crate contents. That is intended: cargo is load, and the hull plan keeps load out of the design file. |
| P1 | Record time and docking speed for each trial. | Phase 4, used here for powered trials | Open. `src/sail-trials.js` covers leeway, speed made good and sail comparison, but records no time or docking speed. |
| P1 | Show heading and vertical speed. | Phase 3 | Open. The helm readout shows speed, trim, reef, leeway and speed made good, but no heading or vertical speed. |
| P1 | Adjust target altitude within available lift. | Phase 3 | Open |
| P1 | Attribute a dock impact to the struck part. | Phase 5 | Open. Needs a dock collider, after Stream A. |
| P1 | Verify that spreading ballast increases rotational inertia. | Phase 2 | Done (`test/inertia.test.js`) |
| P2 | Compare wood and metal panels by mass and durability. | Phase 5 | Partly done. Material is applied to mass and impact damage (`massOf` and `materialOf` in `parts.js`). The builder has a Wood or Metal picker, shows each part's mass and shades metal parts. It does not show durability or compare the two side by side. |
| P2 | Compare available lift and loaded weight before committing a refit. | Phase 5 | Done through the builder lift readout, which updates in the draft before Apply. |
| P2 | Fall back to a dock if the custom hull's helm tile is lost. | Phase 6 | Open |

**Pass when** a player launches Skylark from the home dock, moors at the destination dock below a set speed, loads cargo and refits, then flies home. The trial record shows a measurable change in time or climb rate. Overloading the ship blocks launch or makes it descend. A recorded helm trace of the outbound trip ends at the same pose at 30 and 120 frames per second.

This also meets the Phase 3 pass test if the player docks after a centered and an offset thruster run.

Cargo items stay as mass only. Gathering and inventory belong to Phase 10.

## Milestone 2 — Sail home, and two tabs see one ship

Two independent streams that share only the sim step interface. Both use the Milestone 1 docks and route.

**Stream A: sailing (Phase 4)**

| Pri | Item | Status |
| --- | --- | --- |
| P0 | Drive a windsock from a constant wind vector in the simulation. | Done, outside plan. A windsock on the mast follows `ship.wind`, and the game sets a steady 6 m/s wind on start and reset. |
| P0 | Show apparent wind using air velocity relative to the sail mount. | Open. The windsock shows the true wind, not the apparent wind. |
| P0 | Let the pilot trim the sail. | Done, outside plan. [ and ] trim the sail by 0.1 rad steps, up to 1 rad either side. |
| P0 | Apply sail lift and drag at the sail center using angle of attack. | Partly done, outside plan. `fly` applies drive along the heading and 35% of the side force as leeway, with trim and reef. Sailing is live in play. |
| P0 | Add a fin to resist sideways drift. | Open. A fixed leeway fraction in `sim.js` stands in for the keel. There is no fin part, so placement cannot change drift. |
| P0 | Make rudder authority depend on airflow. | Open |
| P1 | Let the pilot reef the sail to reduce force. | Done, outside plan. T cycles full, half and storm sail (100%, 50% and 20%). |
| P1 | Show leeway and speed toward a selected buoy. | Done, outside plan, for one fixed buoy at (1, -30). The player cannot select a buoy. |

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
| P0 | Add a ledge climb onto the deck. | Phase 7, needed to recover a crew member overboard | Done, outside plan. C pulls an airborne player up onto a deck edge within 1.7 m. |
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

At most four code streams run at once. File ownership follows [boundaries](../docs/boundaries.md): `src/sim.js`, `src/flight.js` and `src/contact.js` belong to the simulation foundation stream until it merges.

| Milestone | Streams |
| --- | --- |
| 1 | Simulation foundation: the `flight.js` extraction, checked against the golden ship trace. Then lift, cargo and mooring through the force seam. Docks (`hector/docks-*`): visible dock markers and the meter grid in new render modules, reading `docks` from `terrain.js`. They must not edit `contact.js`, `sim.js` or `flight.js`, per the Chief Architect. Dock colliders and a sprung mooring line come after Stream A. The idle-drift fix goes to whoever owns `game.js` start-up, or to Stream A if it changes `sim.js`. |
| 2 | Sailing (force through the physics stream, windsock and readouts in `game.js`) and the transport spike in parallel. |
| 3 | Authority and prediction, then shared construction and deck replication. The ledge climb can run alongside. |
