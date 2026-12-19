# ADR 0001: Stage Rapier behind a ship-physics adapter

[Physics and testing](../physics-and-testing.md) · [Development boundaries](../boundaries.md) · [Roadmap Phase 2](../../plans/20261214.md#2-make-construction-affect-physics)

- **Status:** Accepted as the recommended rigid-body path; adoption deferred
- **Date:** 16 December 2026
- **Direction owner:** Hector
- **Technical ruling:** Authoritative server accepted; Rapier packaging and handling changes deferred

## Context

The current analytic model already provides powered flight, hover, bank, part-derived handling, island contact and moving-deck traversal. `src/lift.js` provides pure lift-capacity calculations, `src/cargo.js` provides pure loaded-mass calculations, and `src/aero.js` provides pure apparent-wind and sail coefficient calculations. The next Phase 2 requirements add loose bodies under gravity, compound colliders, material-based mass and inertia, force-limited lift, ballast effects and later detached sections.

Extending the present sphere-versus-triangle contact solver to meet those requirements would make the project responsible for a general rigid-body engine. A full migration of traversal and ship behavior at once would create too much regression risk.

The repository has no release build. Browser and Node execute source files directly.

## Decision drivers

1. Keep the starter craft playable after every small change.
2. Meet Phase 2 without implementing general rigid-body machinery locally.
3. Preserve the fixed 60 Hz simulation interface.
4. Run identical engine bytes in browser and Node.
5. Keep engine handles out of gameplay state, blueprints, rendering and transport.
6. Reuse `src/lift.js` and the existing material/mass calculations.
7. Preserve a rollback path until replacement scenarios pass.
8. Measure payload and tick cost before setting part-count limits.

## Options

### Continue the analytic model

This avoids a dependency, asynchronous startup and added payload. Existing handling stays stable. It also requires custom implementations for compound contact, angular response, sleeping, loose bodies and detached sections. This option fits only if those roadmap requirements are removed.

### Replace ship and traversal physics together

One engine could eventually cover ships, characters and ropes. The first migration would change powered handling, moving-deck carry, jumping, grappling and contact together. Failures would be difficult to isolate, and character-controller work is not needed for the Phase 2 acceptance test. This option is rejected.

### Migrate ship rigid bodies through an adapter

Rapier supplies compound bodies, contact events and inertia while the existing simulation keeps tick ordering, gameplay forces and traversal. The old contact path can remain until scenario parity is proven. Costs include asynchronous initialization, static payload, temporary comparison code and deliberate handling reconciliation.

## Decision of record

Continue the analytic model through Milestone 1 powered flight and Milestone 2 sailing. Neither milestone vendors or initializes Rapier.

When work reaches the first general rigid-body feature, such as dropping parts under gravity or detached breakage with inherited velocity, staged Rapier adoption behind one ship-physics adapter is the recommended path of record. That trigger requires Hector to approve packaging and handling-parity trade-offs before dependency work begins. Traversal, grapple constraints, construction validation and force-design formulas remain analytic in the first migration.

If the trigger is approved, use these constraints:

1. Evaluate pinned `@dimforge/rapier3d-compat` version `0.21.0`.
2. Vendor the required module and license; do not execute physics code from a CDN.
3. Import the same vendored bytes in browser and Node.
4. Step Rapier exactly once per `DT` tick.
5. Create and remove physics objects in sorted stable-ID order.
6. Preserve world pose and linear/angular velocity when rebuilding after a refit.
7. Keep Rapier worlds and handles behind the adapter described in `docs/boundaries.md`.
8. Keep force models pure. Powered thrust, `src/lift.js` and `src/aero.js` return values that the flight layer converts into force and torque requests.
9. Keep traversal analytic until a separate decision and acceptance test justify changing it.
10. Retain the current contact path until Rapier passes the existing starter, skiff, raft, cliff, underside, damage and passenger scenarios.
11. Use future server authority with prediction and reconciliation, not peer lockstep.

## Lift integration

`src/lift.js` remains the only lift-rating table.

1. The catalog and builder expose installed lift-module types.
2. `parts.js` supplies material-adjusted mass.
3. `lift.js` calculates capacity, weight and remaining force from finite plain values.
4. `flight.js` or the physics adapter applies no more than the available upward force.
5. The builder displays remaining capacity from the same functions.

Do not duplicate `LIFT` values in Rapier metadata. Keep the finite-value validation in `src/lift.js`, which counts non-finite health as zero lift.

## Migration plan

### Prerequisite: simulation foundation

Status: Stream A is parked. Its input-clamping step merged as `sanitizeCommand`; the snapshot and command work is William Angel's netcode. The original plan follows. Stream A proceeds now because it benefits the analytic milestones and future networking independently of Rapier. It adds the integer tick and snapshot codec, converts out-of-band actions to tick-stamped commands, clamps authoritative inputs, splits ship stepping from player stepping, and extracts `fly` into `src/flight.js`. The extraction names powered-thrust, sail and lift-control terms while preserving their existing pre-drag, post-drag and altitude-control phases exactly. A single physical force/torque sum is a later behavior change, not part of extraction. The existing movement trace, flight characterization and complete live-tip suite guard the refactor; QA's later action-trace extension does not block it. Existing test results and browser behavior must not change except for explicit new validation tests.

A Rapier feature branch starts only after the rigid-body trigger and Hector's packaging and handling decisions. It branches from the then-current remote development tip, not from the historical lift-capacity branch because `src/lift.js` is already integrated.

### Slice A: compatibility spike

- Initialize the vendored module in browser and Node.
- Drop one deck-tile body onto a fixed dock collider at `DT`.
- Run the ordered fixture twice and compare final pose and, where valid, a Rapier snapshot hash.
- Record payload, initialization time and fixed-step cost.
- Do not change the playable ship.

### Slice B: starter ship adapter

- Create one dynamic ship body with child colliders mapped to stable part IDs.
- Convert existing thrust, hover and lift demand into force requests.
- Convert contact events to `{ partId, normalSpeed }` for current damage logic.
- Keep the analytic path available during comparison.

The starter must fly, coast, bank, contact island tops, cliffs and undersides, reverse clear, carry a passenger and reset.

### Slice C: custom hull mass properties

- Build custom colliders in sorted part-ID order.
- Apply `massOf(part)` so material choice affects mass consistently.
- Preserve pose and velocities through refit rebuilds.
- Verify mirrored engines, offset thrust and ballast placement.

Starter, skiff and raft must pass handling and contact scenarios without shifting during rebuild.

### Slice D: lift limit and loose parts

- Add lift modules to catalog and builder.
- Use `src/lift.js` for available force and capacity display.
- Make excess mass descend under gravity.
- Drop loose parts and later detach failed sections with inherited velocity.

Phase 2 passes when the empty hull hovers, excess cargo descends and moving ballast changes balance.

## Determinism requirements

Rapier documents cross-platform determinism for matching versions, initial values, parameters and insertion order. It also warns that surrounding JavaScript transcendental calculations may differ across platforms.

Therefore:

- Pin version and integrity metadata.
- Use identical vendored bytes in browser and Node.
- Sort body, collider and joint operations by stable ID.
- Record commands by integer tick.
- Compare gameplay pose within documented tolerances.
- Use snapshot hashes only for fixtures whose initialization avoids platform-varying operations.
- Do not claim full bit equality while gameplay forces depend on JavaScript `Math.sin` or `Math.cos`.

These constraints support repeatable tests. Multiplayer consistency still comes from an authoritative server.

## Performance evidence

The compatibility spike records:

- Vendored and compressed bytes.
- Browser and Node initialization time.
- Median and 95th-percentile fixed-step cost for starter, skiff and raft.
- Fixed-step cost for representative 50-, 150- and 500-part compound bodies.
- Collider count and memory growth after repeated refits.
- Contact-event count and allocation during sustained island contact.

Prefer simple primitives and convex shapes. Do not create one dynamic triangle mesh per visual part. Collider merging may reduce count only if it preserves stable part attribution for damage.

This ADR does not invent a performance threshold before measurements exist.

## Consequences

### Positive

- Phase 2 gains a maintained rigid-body foundation.
- Lift, sail and construction rules stay independently testable.
- Browser, Node tests and a future server retain one fixed-tick interface.
- Migration remains reversible until each scenario passes.

### Negative

- Static payload and startup time increase.
- Startup becomes asynchronous.
- A temporary analytic/Rapier comparison path adds code.
- Handling values and golden traces may need explicit reviewed updates.
- Merged colliders require careful part attribution.

## Decision record

1. **Packaging:** deferred to Hector at the rigid-body trigger. No Rapier package or vendored WASM enters the repository before approval. The technical recommendation is the measured compatibility module if preserving the no-build release remains the priority.
2. **Handling parity:** deferred to Hector at the trigger. The analytic model remains authoritative until a reviewed replacement passes scenario and feel-parity tests. Any accepted difference must be explicit and recorded.
3. **Multiplayer consistency:** decided. Use an authoritative server with client prediction and reconciliation, not peer lockstep.

## Sources

- [Rapier JavaScript determinism](https://rapier.rs/docs/user_guides/javascript/determinism/)
- [Rapier JavaScript setup and compatibility packages](https://rapier.rs/docs/user_guides/javascript/getting_started_js/)
- [npm registry metadata for `@dimforge/rapier3d-compat` 0.21.0](https://registry.npmjs.org/@dimforge%2frapier3d-compat/latest)

External source content was rephrased for compliance with licensing restrictions.
