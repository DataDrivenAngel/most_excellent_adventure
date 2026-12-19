# Backlog • First voyage

[Development roadmap](20261214.md) · [Hull construction](modular-hull.md) · [Sky games research](sky-games-research.md) · [Vision](../docs/vision.md) · [Module boundaries](../docs/boundaries.md)

**Goal** — Two browsers complete a voyage together. The roadmap defers world expansion until then, so this backlog covers the three milestones that reach it. Each item names an open roadmap item. Nothing here adds islands, regions or systems outside the roadmap.

**First target** — Milestone 1, the solo round trip, approved by the CEO. It turns the roadmap's longer-term goal into a single-player test under powered flight: fly to a dock, change the design, and feel the difference on the way home. Later milestones reuse its docks, trial record and trace. Hector has not yet confirmed the milestone order.

Status was checked against `hector/autonomous-development` at `0eb9349`. The moored-start, lift-module and target-altitude rows and the stream plan were rechecked at `156ab19`. The dock rows and the helm-loss row were rechecked at `2049026`, and the mooring and touch rows at `0679e52`. Netcode is William Angel's to build ([netcode handoff](../docs/netcode-handoff.md)), so the team's work here is single-player and keeping the sim compatible with his netcode.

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
| P0 | Record a golden ship-motion trace before the physics stream changes `sim.js`. Replay it at 30 and 120 render frames per second. | Phase 0 | Done. `shipMotionTrace` in `src/trace.js` covers thrust, turning, banking, altitude and coasting. The game now starts with a steady wind, but the trace and the other headless tests start with zero wind, so they do not cover the default play state. A helm trace of the outbound trip is open. |
| P0 | Keep the idle starter ship in place under the steady wind. | Roadmap rule: keep the starter craft playable in every commit | Done. Without it, the parked starter ship drifts 115 m in five minutes. The game starts and resets moored at the home dock (`moor` in `game.js`). While moored, `fly` holds the berth against the wind and an altitude offset (`test/mooring.test.js`, `test/altitude-override.test.js`). G casts off. At the helm, thrust or lift past the 0.05 deadband also casts off, decided inside `step`; a command already held when the ship moored counts only after a neutral helm tick (`test/helm-cast-off.test.js`). The guide tells the pilot how to cast off. |
| P1 | Moor at a dock on touch. | Phase 3 | Done in code (`test/moor-prompt.test.js`). At the helm, a **Moor** / **Cast off** button shows above the touch action pad when the ship is moored or `mooringCheck` passes, and runs the G key path. The touch stick's thrust casts off like **W**. The guide says why a moor fails near a dock. Not yet tried on a touch device. |
| P2 | Extract `fly` into `src/flight.js` without changing behavior. | [Boundaries](../docs/boundaries.md) | Optional readability refactor, not a gate (`b84dded`). `hector/sim-foundation` is parked. Gameplay physics may go straight into `sim.js`. |
| P0 | Display a meter grid and two docks: a home dock near spawn and a destination dock on an existing island. | Phases 0 and 10 | Partly done. `docks` in `src/terrain.js` holds two berths: one at spawn and one off the far island at (30, 6). Each is a point, a 4 m radius and the index of its island. Each dock has a lamp on the ground of its island and a berth ring, which shows while the ship is not moored (`src/mooring-view.js`). There is no meter grid and no dock collider: each dock has only a 1 m contact sensor at its point, which can strike the hull but never pushes it out (`test/dock-impact.test.js`). |
| P0 | Add a low-speed mooring action near the dock. | Phase 3 | Done. G moors within 4 m of a dock across and 4 m above or below it, at up to 3 m/s (the speed up to which a contact costs no health), and casts off again, by G or by thrust or lift at the helm (`test/helm-cast-off.test.js`). The ship snaps to a hard hold. A rope drawn from the hull to an anchor on the island top while moored is only for show and never pulls. |
| P1 | Moor at an island's shore away from the docks. | Phase 3 | In review (`hector/m2-shore-mooring`). With no dock in reach, a slow ship whose hull lies within 6 m of an island's rim can moor there and is held as at a dock; the rope runs to an anchor on the ground 1 m inland and keeps above the ground (`test/rope-ground.test.js`). Only docks start and finish trials. `test/shore-mooring.test.js`, `test/shore-mooring-view.test.js`. |
| P0 | Return to build mode while moored. | Phase 3 | Done. The shipyard opens whenever the ship is moored at a dock (`atDock` in `src/sim.js`). Moored at a shore, it opens only from the deck, as in flight. |
| P0 | Add a lift module with a maximum upward force. | Phase 2 | Partly done. Lift pods are in the catalog, and the builder places Lift and Light lift pods. On a hull with pods, `fly` applies the lift limit after whichever controller proposed the altitude change (hold, manual or neutral), so an overloaded ship always loses altitude, at a rate set by the shortfall as a fraction of the ship's weight and by its climb rate (`3f13b5d`, `test/lift-limit.test.js`). Ships without pods keep the old unlimited hover. Non-finite health and prototype keys count as zero lift (`58049bc`). |
| P0 | Display remaining lift capacity in the builder. | Phase 2 | Done. The builder shows capacity against loaded weight and marks an overload (`src/lift-readout.js`). |
| P0 | Launch a custom hull and enforce its lift limit. | Phase 2 | Done. The builder warns about an overload and an overloaded ship sinks in flight. Apply stays allowed, so a player can feel the overload. |
| P0 | Add a cargo crate whose contents contribute mass. | Phase 5 | Done. The builder places a crate with set quantities of ore, timber and water, and the contents add to ship mass. Blueprints do not save crate contents. That is intended: cargo is load, and the hull plan keeps load out of the design file. |
| P1 | Record time and docking speed for each trial. | Phase 4, used here for powered trials | Done (`3d4ff2d`, `test/trial-timing.test.js`). The sim tracks `trialTime`, `dockingSpeed` and `trialRunning`: the clock starts on leaving a dock and stops with the arrival speed on berth. |
| P1 | Show heading and vertical speed. | Phase 3 | Done (`8de7123`). The helm readout shows compass heading and climb rate, with speed, trim, reef, leeway and speed made good. The builder can also take the helm directly. |
| P1 | Adjust target altitude within available lift. | Phase 3 | Done (`3f13b5d`, `b72390f`). `-` and `=` move the hold 5 m within the -12 m to 12 m band through `setAltitudeTarget`, `0` switches it off, and Space or Q fly by hand until released. The lift limit binds the hold (`test/altitude-setter.test.js`, `test/altitude-override.test.js`, `test/lift-limit.test.js`). |
| P1 | Attribute a dock impact to the struck part. | Phase 5 | Done (`test/dock-impact.test.js`). `contact.js` attributes a dock impact to the part driven hardest into the dock, like an island strike (a sphere at the dock point; there is no pier). Each raise of the strike within one contact episode is paid by the part that made it. |
| P1 | Verify that spreading ballast increases rotational inertia. | Phase 2 | Done (`test/inertia.test.js`) |
| P2 | Compare wood and metal panels by mass and durability. | Phase 5 | Partly done. Material is applied to mass and impact damage (`massOf` and `materialOf` in `parts.js`). The builder has a Wood or Metal picker, shows each part's mass and shades metal parts. It does not show durability or compare the two side by side. |
| P2 | Compare available lift and loaded weight before committing a refit. | Phase 5 | Done through the builder lift readout, which updates in the draft before Apply. |
| P2 | Fall back to a dock if the custom hull's helm tile is lost. | Phase 6 | Done (`test/helm-loss.test.js`). The pilot is set down on the nearest dock's island at `dockLanding`, or on the nearest deck square when that dock has no landing. |
| P1 | Founder a ship whose root part reaches 0 health, then recover it. | Phase 5 | In review (`hector/m2-hull-founder`, `test/founder.test.js`). Before this, nothing happened when the hull reached 0. The ship now falls out of the sky at 5 m/s. Recovery at the last dock, fully repaired, is a stopgap so the run can go on. |
| P2 | Give each ship system its own damage effect, and break a part at 0. | Phase 5 | Open. Direction (17 December): different systems will affect the ship differently. Engines, lift pods, the sail and drag already lose performance with health. Fins, the helm and power parts do not. See [part health](../docs/physics-and-testing.md#part-health-and-performance). Builder and UI work is pinned. |
| P2 | Shed hull pieces as the hull takes damage. | Phase 5 | Open. Direction (17 December): the hull takes damage and has parts come off before it reaches 0. Today a part breaks away only at 0 health, and the root never does. |

**Pass when** a player launches Skylark from the home dock, moors at the destination dock below a set speed, loads cargo and refits, then flies home. The trial record shows a measurable change in time or climb rate. Overloading the ship blocks launch or makes it descend. A recorded helm trace of the outbound trip ends at the same pose at 30 and 120 frames per second.

This also meets the Phase 3 pass test if the player docks after a centered and an offset thruster run.

Cargo items stay as mass only. Gathering and inventory belong to Phase 10.

## Milestone 2 — Sail home

Sailing uses the Milestone 1 docks and route.

**Sailing (Phase 4)**

| Pri | Item | Status |
| --- | --- | --- |
| P0 | Drive a windsock from a constant wind vector in the simulation. | Done. The game sets a steady 6 m/s `ship.wind` on start and reset. The mast windsock shows that wind less the ship's motion at its mount, so it stands out at rest and hangs limp when the ship moves downwind at wind speed. |
| P0 | Show apparent wind using air velocity relative to the sail mount. | Partly done. On the starter, the mast windsock shows the apparent wind at its mount, in the ship's frame (`test/windsock.test.js`, `test/apparent-wind.test.js`). Open: custom hulls have no windsock, the sock ignores bank, and the sail force still reads the wind at the hull's centre (job 1c). |
| P0 | Let the pilot trim the sail. | Done. [ and ] trim the sail by 0.1 rad steps, up to 1 rad either side. |
| P0 | Apply sail lift and drag at the sail center using angle of attack. | Partly done. `fly` applies drive along the heading and 35% of the side force as leeway, with trim and reef. Sailing is live in play. With the sail sheeted to the hull, a broad reach, with the wind 105 to 135 degrees off the bow, drives the ship astern. |
| P0 | Add a fin to resist sideways drift. | Done (PR #19). A fin part sheds sideways drift. Each fin sheds 0.4 /s (`FIN_DAMP`) up to the 0.85 /s cap (`FIN_MAX`), so two fins clearly beat one and a third adds little (`test/fins.test.js`). |
| P0 | Make rudder authority depend on airflow. | Done (PR #19). Authority rises with airflow up to 2 m/s, with a floor of 0.78. |
| P2 | Make fin damage and placement matter. | Open. Part of the Phase 5 item to extend failure to other force-producing modules. A damaged fin bites as hard as a healthy one, and position has no effect. |
| P1 | Let the pilot reef the sail to reduce force. | Done. T cycles full, half and storm sail (100%, 50% and 20%). |
| P1 | Show leeway and speed toward a selected buoy. | Done for one fixed buoy at (1, -30), now drawn as a banded mark with a top mark and a balloon. The player cannot select a buoy. |

**Pass when** the Phase 4 test passes between the Milestone 1 docks. The pilot removes both engines in the shipyard, sails downwind, tacks back upwind and docks. Two sail placements are compared in identical wind using the trial record. Status: the voyage passes headless, not yet in a browser (`test/sail-home.test.js`). The engine-less starter runs downwind to the far dock in 61 s, beats home with 6 tacks in 188 s and moors both times. The placement comparison is not possible yet: `fly` in `src/sim.js` only checks that a mast is fitted and never reads where it stands.

The starter has no fin and still beats upwind, using trim (`test/sail-home.test.js`). An engineless raft with one fin makes headway upwind with the sail sheeted to the hull (`test/fins.test.js`). Treat fins and trim as part of the sail force work, not as polish.

**Transport (Phase 8, first half): William Angel's.** The rows below stay as the roadmap's checklist. The team does not build them. It keeps the sim compatible, and the security checklist applies to William's server.

| Pri | Item | Status |
| --- | --- | --- |
| P0 | Record the Breakout source revision and licence (Phase 0). | Open |
| P0 | Compare the step interface with Breakout (Phase 0). | Open. William's, informed by `docs/netcode-handoff.md`. |
| P0 | Port the shared HTTP and WebSocket listener, heartbeat and dead connection cleanup. | Open |
| P0 | Replace match rotation with one persistent test session. | Open |
| P0 | Adapt the authoritative tick loop to step the ship fixture. | Open |
| P0 | Send a full blueprint and current pose on join. Stream tick-stamped transforms and velocities. | Open |
| P1 | Adapt Breakout's interpolation buffer to positions and quaternion rotations. | Open |
| P1 | Reuse its connection indicator and latency diagnostics. | Open |

**Pass when** two tabs on one machine show the same ship making the same turn, driven by a replayed trace on the server.

Rapier rigid bodies join only when rigid-body features need them and the owner approves.

## Milestone 3 — Two-browser voyage

Finishes Phase 8 and reaches the Phase 9 core milestone. The Phase 8 and Phase 9 networking rows are William's. The team owns the single-player pieces, such as the ledge climb, and the two-browser play test.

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
| P0 | Add a ledge climb onto the deck. | Phase 7, needed to recover a crew member overboard | Done. C pulls an airborne player up onto a deck edge within 1.7 m. |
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

At most four code streams run at once. Since `b84dded`, [boundaries](../docs/boundaries.md) no longer reserves `src/sim.js` or requires the `flight.js` extraction first. The state and command contracts, determinism, input validation and the read-only render rule still apply.

| Milestone | Streams |
| --- | --- |
| 1 | Docks: the meter grid, then dock colliders. A helm trace of the outbound trip, run with the steady wind. |
| 2 | Apparent-wind display. |
| 3 | William's netcode. The team supports it with sim fixes and runs the two-browser play test. |
