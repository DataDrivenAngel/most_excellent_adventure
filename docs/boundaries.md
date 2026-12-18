# Development boundaries

[Architecture](architecture.md) · [Physics and testing](physics-and-testing.md) · [Git flow](git-flow.md) · [Physics ADR](adr/0001-physics-engine.md)

This document supplements the existing module map. It defines the data contracts and file ownership needed for concurrent Phase 2 and Phase 4 work.

The boundaries were audited on `bbb80fc` and revalidated on `91203a2`, which includes material persistence plus the additive cargo, lift, sail, builder-input and QA trace modules. At that time the latter baseline was Biome clean with 101 passing tests.

> **Status update (supersedes the foundation-stream regime below).** Netcode —
> the plain-data snapshot/restore codec, the tick-stamped command/envelope layer,
> the session and crew model, and prediction/reconciliation — is **William
> Angel's** to build. See [`netcode-handoff.md`](netcode-handoff.md). As a
> result:
>
> - The **"Simulation foundation A" / Stream A** plan is parked. Its clamping
>   step already merged (`sanitizeCommand` in `src/sim.js`); the snapshot and
>   command-module commits are William's seam and do not land here.
> - The reservation making Stream A the **sole editor of `src/sim.js`** and the
>   requirement to **extract `flight.js` before wiring force terms** are **lifted**.
>   There is no pending foundation merge to protect, so analytic gameplay physics
>   (lift, cargo, sail force/torque, energy) may be wired directly into `sim.js` /
>   `fly()`. The `fly()`→`flight.js` extraction is now an **optional readability
>   refactor**, not a gate, and does not block feature work.
> - The **state/command data contracts, coordinate and determinism rules, input
>   validation, blueprint-as-intent, and the rendering read-only rule below still
>   hold** — they are what keep the sim netcode-compatible for William.
> - The repo is the `DataDrivenAngel` account (**Will's**); `main` branch
>   protection, `CODEOWNERS` enforcement, required CI checks and Pages settings
>   are Will/admin actions.
>
> Treat the "Tick orchestration", "Concurrent ownership matrix" and "Integration
> order" sections below as historical context for how the foundation refactor was
> planned, not as active gates.

## Simulation contract

`createState()` creates the authoritative aggregate. `step(state, command)` mutates it once at `DT = 1 / 60` and returns no value.

### Coordinate and ordering rules

- Distances use metres, time uses seconds and mass uses kilograms.
- World and ship-local coordinates use Y up. Ship-local +X points toward the bow and +Z points to starboard.
- Angles use radians. `ship.yaw` rotates around world Y; `ship.bank` rotates around the forward X axis.
- Rendering may call zero or more fixed ticks per frame, but it never changes tick order.
- Authoritative code does not read the DOM, device input, renderer state, wall clock or unseeded randomness.
- Physics objects must be created and removed in stable, sorted part-ID order. This is not true yet: `pieces(parts)` returns parts in object-key order, not sorted (see the [netcode handoff](netcode-handoff.md)).

### State boundary

| State | Owner | Future replication class |
| --- | --- | --- |
| Ship pose and velocities | Simulation or physics adapter | Authoritative snapshot |
| Drive, altitude demand and handling state | Flight model | Authoritative snapshot |
| Installed parts and runtime health | Hull and parts domain | Authoritative configuration |
| Impact part, normal speed, struck part type and health after the strike, expiry time | Contact adapter | Event and UI |
| Player pose, velocity and traversal flags | Traversal | Authoritative player state |
| Engine animation phase | Renderer-facing simulation value | Cosmetic |

The live aggregate is not a network format. It contains Three.js `Vector3` values, and ladder state can reference a live part record. Multiplayer requires a plain-data snapshot/restore codec with stable ship, part and anchor IDs.

The current aggregate also has one `player` and one global `piloting` boolean. That shape is an offline-client fixture, not an authoritative multiplayer session model. Before Phase 8, server state must separate shared ship simulation from a `crewId`-keyed player map and server-held seat leases.

A helm lease contains at least `{ shipId, crewId, grantedTick, expiresTick }`. The server grants, renews, transfers and revokes it. A client never asserts that it is the pilot. Helm commands are accepted only from the connection that the server bound to that `crewId` during join or reclaim, with sequence and tick validation. On disconnect, expiry, transfer or revocation, the server immediately replaces the held helm command with neutral thrust, steer and lift before another crew member gains authority. The offline client may adapt its single player to a local crew record, but shared simulation code must not depend on one global pilot flag.

Reconnect tokens, connection records and transport credentials stay in the session layer. They never enter the simulation aggregate, snapshots, replays or blueprints.

Blueprint version 2 persists an optional validated `material` on each placement; version 1 designs remain loadable and default to wood. Health, pose, velocity and crew state remain runtime-only. A validator accepts a material only when `Object.hasOwn(materials, key)` is true. Cargo inventory applies the same own-key rule to `ITEMS`; inherited keys such as `constructor` are invalid.

### Command boundary

| Mode | Fields | Range |
| --- | --- | --- |
| Walking | `x`, `z` | Unit-length world-space direction |
| Jumping | `jump` | `typeof jump === "boolean"`; edge for one tick |
| Sprinting | `sprint` | Only literal `true`; read every tick |
| Grappling | `reel` | `[-1, 1]` |
| Piloting | `thrust`, `steer`, `lift` | Each `[-1, 1]` |

The authoritative boundary must reject non-finite numbers and clamp ranges before movement, force or rope calculations. Inside the simulation, `step()` passes every command through `sanitizeCommand`: non-finite fields become 0, `thrust`, `steer`, `lift` and `reel` clamp to [-1, 1], and walking magnitude is clamped. A server must still reject malformed messages at its own boundary.

`toggleHelm` (also called by the Shipyard's **Take the helm** button), grapple attach and release, ladder start, the ledge grab (`grabLedge`), `install`, mooring (`moor`, `unmoor`, also run by the touch **Moor** / **Cast off** button through the G key path), sail trim and reef, the altitude hold and dock repair (`repairPart`) currently mutate state outside `step`. A cast-off by thrust or lift at the helm is decided inside `step`. The [netcode handoff](netcode-handoff.md) lists every write outside `step`, including the direct writes in browser code. `src/trace.js` records per-tick movement input only. Full-session replay requires an integer tick plus tick-stamped action commands. Existing public functions may remain wrappers for the offline client.

A network command envelope carries the crew identity associated by the server session, a monotonic sequence and an intended tick. Parsed client JSON is validated into that internal command type before simulation code sees it. Accept at most one envelope per crew member per simulation tick. One envelope may carry continuous movement input plus ordered actions, with at most one action of each type. Reject an envelope containing duplicate action types before applying any action; an invalid first action cannot permit another attempt of the same type. Distinct actions such as release followed by grapple may run in their declared order. Helm actions express an idempotent desired state, not a toggle. Drop repeated or older sequence numbers, and reject intended ticks outside a fixed documented window around the current server tick. Receiving more packets never advances a player or ship more than once in one tick.

The client may request a grapple using an object ID and aim direction. Validate aim components as finite numbers and require a unit vector within tolerance. The server resolves the actual anchor against authoritative geometry and reach; it never passes client-created vectors or arbitrary `{ fixed }` anchors to `attach`.

A submitted blueprint is design intent, not replacement runtime state. The server permits one designated crew editor, and only while the ship is moored. Server-side build validation rejects stale blueprint revisions, preserves health and other runtime fields only when both stable part ID and type match, and rejects delete-and-replace attempts as repair. Reassembling a client submission never provides free repair or mid-flight editing.

Validation runs outside the fixed-tick critical path with per-crew rate and size limits. A 355-part design took about 20 to 60 ms to validate in `assemble` on a loaded desktop, one to several 60 Hz ticks, so synchronous validation in the simulation loop is prohibited. Benchmark representative and maximum-size designs before choosing a worker or optimized validator.

## Phase boundaries

### Tick orchestration: `src/sim.js`

> Superseded as an active gate — see the status update at the top. Stream A is
> parked (netcode is William's), the sole-editor reservation and extraction-first
> rule are lifted, and analytic physics may be wired directly into `sim.js`.

`sim.js` owns state creation, fixed-tick ordering, traversal transitions and the sequence in which ship motion and passenger motion run. Wave 2 Stream A is its sole editor until the foundation lands. Phase 2 rigid-body integration and Phase 4 simulation wiring do not branch until Stream A merges.

Stream A lands these separate reviewable commits in order:

1. Add an integer tick plus plain-data snapshot and restore without changing behavior.
2. Queue tick-stamped actions; keep `toggleHelm`, grapple, ladder and install functions as offline wrappers.
3. Reject non-finite command values and clamp helm and reel fields at the authoritative boundary.
4. Split ship stepping from per-player stepping without changing tests or results.
5. Extract `fly` into `src/flight.js` without changing behavior.

All five commits are authorized now. The existing movement-only trace plus the complete test suite at the live development tip are the regression guard for extraction. Expanded action traces improve coverage after commit 2 but do not block Stream A.

The `fly` extraction is approved as a prerequisite refactor. `sim.js` keeps world and player tick ordering. `flight.js` accepts the ship plus one already-authorized helm command and never inspects a global player or seat flag. The offline adapter may continue selecting that command from its single `piloting` flag until the crew model lands.

`flight.js` establishes named analytic terms while preserving the current phase order exactly: powered thrust before drag, existing yaw and bank controllers, drag, sail force from post-drag velocity, lift-pod altitude control, then hover and position integration. The analytic seam may keep separate pre-drag and post-drag force accumulators so extraction changes no golden result. Lift capacity remains a control on altitude demand, not a physical force. Torque may be collected but remains unapplied until every supported hull has an inertia contract. A missing term contributes zero. `parts.stats()` remains derived mass and handling data and does not become a sail-state container.

One ship-local force and torque sum remains the target for a later physical integrator. Moving sail across drag, converting lift control to force, or applying torque are explicit behavior changes with separately reviewed golden updates; they are not part of the extraction. Rapier eventually replaces the integrator, not tick ordering or force-term ownership.

### Rigid-body adapter: current `src/contact.js`, future `src/physics.js`

The adapter owns Rapier initialization, worlds, bodies, colliders, part-ID mapping, force application, stepping, pose extraction and contact events. Rapier handles do not enter state snapshots, part records, blueprints, rendering or messages.

Every Phase 2 or Phase 4 feature branch starts from the current remote `hector/autonomous-development` tip. None branches from `hector/lift-capacity`; that work is already integrated as `src/lift.js`. Milestone 1 powered flight and Milestone 2 sailing continue on the analytic integrator. A Rapier-specific branch remains held until the first general rigid-body item and Hector's dependency and handling decisions.

Its responsibility boundary is:

```js
await createPhysicsWorld({ parts, terrain });
physics.rebuildShip(parts, pose);
physics.applyShipForces({ force, torque, lift });
physics.step(DT);
physics.readShipPose(targetShipState);
physics.contacts();
physics.dispose();
```

These names are illustrative, not approved signatures. The physics stream documents the final browser-and-Node interface.

### Lift capacity: `src/lift.js`

`src/lift.js` already owns rated upward force, load weight, remaining capacity and the lift-limit predicate as pure number calculations. Phase 2 reuses it rather than creating another rating table.

The catalog and builder supply installed lift modules. `parts.js` supplies mass. `lift.js` computes capacity. `flight.js` or the physics adapter applies no more than that capacity.

`liftCapacity` reads health through `healthOf` in `hull.js`, as every other health reading does: a non-finite or non-number health counts as 0, and an inherited type key counts as zero lift (`Object.hasOwn`), so a network-derived or restored record cannot poison the total or turn capacity into `NaN`. Keep that validation when such records reach this function.

### Input traces: `src/trace.js`

The QA determinism stream owns `src/trace.js` and `test/trace.test.js` until the Wave 2 harness gate is accepted. Other streams consume the trace contract but do not edit it concurrently.

The shipped movement-only trace proves render-rate independence and, together with the full live-tip test suite, is sufficient to guard the behavior-preserving Stream A refactors, including `fly` extraction.

QA extends the harness to tick-stamped helm, grapple and ladder actions after Stream A commit 2 defines and lands the action format. That extension runs alongside later foundation work and is not a prerequisite for extraction. The replay scheduler must preserve `game.js` behavior where `jump` is cleared after the first fixed sub-step of a render frame.

### Sail aerodynamics: `src/aero.js`

`src/aero.js` is the canonical sail-aerodynamics module. It already owns apparent wind, angle of attack and scalar lift/drag calculations with headless tests. Trim, reef and force direction are applied in `fly()` in `src/sim.js`, which calls these functions; do not add a parallel `src/sail.js` or re-derive the existing equations. Torque at the sail mount is not implemented yet.

A future force extension should return finite ship-local `{ force: { x, y, z }, torque: { x, y, z } }` values. Coordinates use +X bow, +Y up and +Z starboard, and torque is `leverArm × force`. `test/aero.test.js` covers apparent wind, angle of attack and the lift and drag curves. `test/sail-sim.test.js` covers the sail force in flight with trim and reef, and `test/input-hardening.test.js` covers non-finite sail controls. No test covers torque yet. Fin resistance remains separate future work.

The sail stream may edit only `src/aero.js` and `test/aero.test.js` while Stream A is active. After the `flight.js` seam lands, a separate reviewed integration commit converts these pure aerodynamic results into the phase-preserving flight terms.

### Cargo mass: `src/cargo.js`

`src/cargo.js` owns pure crate and inventory mass calculations. Phase 2 may consume its totals when testing excess load, but it does not bypass `parts.js` as the assembled ship-mass source. Catalog, inventory and builder wiring remain separate work.

### Construction, persistence and rendering

- `hull.js` owns catalog, materials, placement, connectivity and support rules.
- `parts.js` owns mass, material effects, handling and damage.
- `blueprint.js` owns versioned design validation and persistence data.
- Builder and refit modules own drafts and UI. They never create live physics bodies.
- `terrain.js` owns deterministic island geometry. The adapter may derive fixed colliders but does not make terrain depend on Rapier.
- Traversal remains analytic in the first Rapier slice.

**Rendering and art are read-only consumers of simulation state.** Render modules may interpolate or animate presentation objects, but they never mutate authoritative pose, velocity, force, health, contact, part layout or traversal state. Nothing derived from meshes, materials, lighting, particles, camera, visibility or frame rate feeds back into `src/sim.js`. Browser input enters only through the explicit command boundary; art code does not call simulation mutators. A gameplay effect that depends on light or visibility must first be modeled as explicit simulation data and tested headlessly.

Current procedural `Model` meshes bake each static model into one vertex-colored draw call, and identical block types share geometry. `blocks.js` still clones one mesh and material per installed part, so draw submissions grow linearly with part count. Measured ship-only baselines are:

| Craft | Parts | Triangles | Main-pass draws | Estimated draws with one directional shadow pass |
| --- | ---: | ---: | ---: | ---: |
| Starter | 4 | 7,048 | 9 | 17 |
| Skiff | 23 | 5,449 | 25 | 50 |
| Raft | 37 | 7,993 | 39 | 78 |
| Lookout | 46 | 9,805 | 48 | 96 |

Use these provisional ship budgets until renderer profiling supplies device-specific limits:

- A normal craft up to 150 parts targets at most 30,000 triangles, 24 main-pass draws and 48 ship draws including the shadow pass.
- The Phase 14 stress craft at 500 parts targets at most 100,000 triangles, 32 main-pass draws and 64 ship draws including the shadow pass.
- Structural blocks target an average of at most 200 triangles. Existing blocks range from 24 triangles for a panel to 316 for stairs; helm and sail are hero exceptions.

Meet the draw budget by batching installed blocks into `InstancedMesh` groups keyed by geometry, material family and render mode. Store stable part IDs beside instance indices, translate raycast `instanceId` back to the part ID, and use instance matrices and colors for transform, material choice and health tint. Keep preview ghosts and genuinely unique animated modules separate. Batch opaque and faded editor views separately rather than cloning a material per part. Instancing is a renderer optimization only and must not change part IDs, blueprints, collision shapes or simulation order.

## Concurrent ownership matrix

| Stream | Branch | Owned paths | Excluded paths during concurrency |
| --- | --- | --- | --- |
| Simulation foundation A | `hector/sim-foundation-*` | `src/sim.js`, `src/contact.js`, new `src/flight.js`, new snapshot and command modules, `test/snapshot.test.js`, `test/commands.test.js`, input-boundary tests and `test/flight-*.test.js` characterization tests | Every other author and stream must treat `src/sim.js` and `src/flight.js` as read-only until merge |
| QA determinism | `hector/qa-*` | `src/trace.js`, `test/trace.test.js`, trace fixtures and tests | `src/sim.js`; tick-stamped action extension starts after foundation commit 2 |
| Builder UI | `hector/builder-*` | `src/builder.js`, `src/blocks.js`, `src/ui-input.js`, `test/ui-input.test.js` | Simulation, persistence schema and physics files require a separate owned integration |
| Analytic feature modules | `hector/round4-*` | `src/aero.js`, `src/cargo.js`, `src/lift.js`, catalog and mass integration in `src/hull.js` and `src/parts.js`, focused cargo/lift/sail tests | `src/sim.js` and `src/flight.js`; feature wiring routes through Simulation foundation A until it merges |
| Rapier Phase 2, held | `hector/physics-*` | After foundation: `src/flight.js`, `src/contact.js`, `src/lift.js`, `src/cargo.js` integration, new `src/physics*.js`, physics tests and pinned dependency files | `src/sim.js` unless a separately reviewed integration requires it; sail implementation files |
| Sail thrust | `hector/sail-*` | `src/aero.js`, `test/aero.test.js` | Every other source and test path; integration into `flight.js` is a separate post-foundation commit |
| DevOps baseline | `hector/devops-*` | `.github/**`, standalone benchmark runner and setup documentation | `src/**` unless Operations grants a capped slot |

`.github/ownership.json` mirrors this table, but no script or CI check reads it: the path-ownership check is deferred (see [operations](../plans/operations.md)). This document remains authoritative; a reviewed ownership change updates both files in the same commit. The analytic-feature row intentionally excludes `src/sim.js` and `src/flight.js`, so once a check exists, a branch such as `hector/round4-physics` would report its direct simulation wiring unless it carries an acknowledged ownership-exception trailer.

Lead Engineer is the single person-owner for `src/sim.js`, `src/contact.js`, `src/flight.js` and future physics adapters through Stream A and any later rigid-body work. QA owns trace fixtures and tests; DevOps owns CI and benchmarks. Pure sail work may run in parallel only inside its listed files. The ownership boundary applies to every author, automation and owner-initiated change, not only this agent team; any proposed `sim.js` or `flight.js` change routes through Stream A review until the foundation merges.

Chief Architect independently reviews the Lead Engineer's foundation and sail streams. At review time, fetch the live development and feature tips, then run:

```powershell
git diff --name-only origin/hector/autonomous-development...HEAD
```

Block the review if any changed path falls outside that stream's ownership row. Review the full merge-base diff, run the complete live-tip check, and verify each commit's stated acceptance evidence. Do not review from a fixed historical base or another agent's workspace.

If a stream needs a file owned by another active stream, stop and schedule a later integration commit. Conflict resolution is not an interface-design process.

## Independent-clone scheme

Each agent works in its own clone and coordinates through remote feature branches. No agent shares a working directory or index with another.

Start from a clean clone:

```powershell
git clone -b hector/autonomous-development https://github.com/DataDrivenAngel/most_excellent_adventure.git
cd most_excellent_adventure
git config core.autocrlf false
git add --renormalize .
git checkout -- .
npm ci --registry https://registry.npmjs.org/
npm run check
git fetch origin hector/autonomous-development
git switch -c hector/<topic> origin/hector/autonomous-development
```

Record `git rev-parse --short HEAD` with the baseline result before editing. Do not edit while checked out on `hector/autonomous-development`.

Immediately before every authorized push:

```powershell
git fetch origin hector/autonomous-development
git status --short --branch
npm run check
git push origin HEAD:hector/<topic>
```

Name the destination branch explicitly. Never push to `main` or directly to `hector/autonomous-development`. Once feature commits may be remote, preserve their history; merge the updated integration branch instead of rebasing published commits.

## Integration order

1. Keep the existing movement-only trace green while QA prepares tick-stamped action coverage against foundation commit 2.
2. Land all five Stream A commits in order: tick and snapshot/restore; tick-stamped actions; input clamping; ship/player split; `fly` extraction and the additive force seam. Each commit preserves existing results unless its stated acceptance test requires a new result.
3. Extend QA traces to helm, grapple and ladder actions using the same command format after commit 2; do not hold later Stream A commits for the extension.
4. Merge Stream A and branch Milestone 1 powered-flight and Milestone 2 sailing work from the then-current remote development tip.
5. Review the integrated `src/aero.js` contract against the force-term interface, add missing pure trim or direction tests, and integrate sail forces with the analytic flight seam.
6. Defer Rapier. At the first dropped-part or inherited-velocity breakage item, obtain Hector's packaging and handling decisions, then run the compatibility spike without changing the playable ship.
7. Only after spike acceptance, migrate starter contact and dynamics behind the adapter.

Every stream reports branch, base commit, head commit, changed files, test evidence and known gaps. A person who did not author the stream reviews the complete merge-base diff. The designated integrator fetches the live development tip and reruns checks before merging.
