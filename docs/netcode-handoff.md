# Netcode handoff

**Owner of the netcode: William Angel.** This document does not build the
networking layer. It records what the single-player simulation guarantees
today, what is deliberately *not* built yet, and which choices are left open
for William to make. The team's job is to keep the simulation compatible with a
future authoritative netcode and to keep this page honest as the game grows.

Companion reading: [Development boundaries](boundaries.md) is the detailed data
contract and file-ownership map; [Physics and testing](physics-and-testing.md)
is the determinism rulebook; [Architecture](architecture.md) is the module map;
[ADR 0001](adr/0001-physics-engine.md) covers the physics integrator staging.
Where any of those documents describe a session layer, crew model, snapshot
codec or command envelope, read it as **analysis and a suggestion for William,
not a decision already made.**

Verified against development tip `36eb34b` (167 tests green).

## What the simulation guarantees today

These properties are true now and covered by tests. They are the contract
William can build on.

- **Deterministic fixed step.** One tick is `DT = 1 / 60` s. `step(state, input)`
  advances the state exactly once and returns nothing. `state.time` is a running
  sum of `DT`; the simulation never reads the wall clock.
- **Pure inputs, no environment.** `step` takes a plain object. Authoritative
  code never reads the DOM, device input, renderer, wall clock or unseeded
  randomness. The sim imports only the vendored Three.js math build, so it runs
  headless under `node --test`.
- **Render rate is independent of tick rate.** The same input trace ends at the
  same pose at 30, 60 and 120 fps. `src/trace.js` + `test/trace.test.js` prove
  this; it is the determinism regression guard.
- **Inputs are already validated at the boundary.** `step` runs every command
  through `sanitizeCommand` first: `x`/`z` coerced to finite, `jump` to a strict
  boolean, and `thrust`/`steer`/`lift`/`reel` clamped to `[-1, 1]`. A forged or
  non-finite command cannot reach force or rope math. (This closed a live
  exploit where a crafted command drove the ship to hundreds of m/s or bricked
  its position with `NaN`.)
- **Lookup tables reject inherited keys.** Client-supplied strings that index a
  table — part `material`, cargo `item`, lift pod key — are gated with
  `Object.hasOwn`, so `constructor`/`__proto__`/`toString` resolve to the safe
  default instead of an inherited member that would poison mass or lift.
- **Stable ordering.** Parts are created and removed in sorted part-ID order;
  tick order is fixed regardless of how many ticks a frame runs.
- **Blueprints are versioned, runtime state is not persisted.** `blueprint.js`
  v2 persists an optional validated `material`; v1 loads and defaults to wood.
  Health, pose, velocity and crew state are runtime-only.

Coordinate and unit conventions (metres / seconds / kilograms, Y up, ship-local
+X bow and +Z starboard, radians) are listed in `boundaries.md` and must not
drift.

## What is NOT built yet (William's to design)

None of the following exist in the codebase. Nothing in the team's docs should
be read as having pre-committed their design.

- **No wire format / snapshot codec.** The live aggregate from `createState()`
  is an in-memory offline fixture, not a network format: it holds Three.js
  `Vector3` instances and can reference live part records. There is no
  plain-data `snapshot()`/`restore()` pair. Earlier notes that one was merged
  were incorrect — it is not in the tree.
- **No server / client split and no transport.** There is no authoritative
  server, no `ws` or other transport, no connection or session records, no
  reconnect tokens.
- **No multiplayer session model.** The aggregate has a single `player` and one
  global `piloting` boolean. There is no `crewId`-keyed player map and no
  server-held helm/seat lease.
- **No command envelope, sequencing or tick-stamped actions.** `step` takes one
  movement/helm command per call; out-of-band actions (`toggleHelm`, grapple
  attach/release, ladder start, `install`) mutate state through their own
  exported functions, not through a tick-stamped queue.
- **No prediction, reconciliation or interpolation.**

## Open architecture decisions reserved for William

The team has opinions (in `boundaries.md` and ADR 0001) but these are **his
calls**, not settled:

- Authoritative-server vs lockstep; whether to use prediction + reconciliation.
- The snapshot/restore format and the stable ID scheme for ships, parts and
  anchors.
- The command-envelope shape (crew identity, sequence number, intended tick) and
  the accept/reject window around the current tick.
- The helm/seat-lease model and how authority transfers on disconnect.
- Where blueprint validation runs. A 355-part design currently takes ~50 ms to
  validate (≈3 ticks at 60 Hz), so it must not run synchronously inside the tick
  loop — but whether that lives in a worker, an optimized validator or elsewhere
  is open.

## How the team keeps things compatible (without building netcode)

So William inherits a clean seam rather than a tangle:

1. **Keep `step(state, input)` pure and deterministic.** No wall clock, no
   randomness, no renderer or DOM reads. Every new gameplay feature gets a
   fixed-input regression test (see `physics-and-testing.md`).
2. **Validate all externally-supplied data at the boundary.** Extend
   `sanitizeCommand` and the `Object.hasOwn` table guards whenever a new command
   field or lookup table is added, before the value reaches sim math. Assume the
   value is attacker-controlled.
3. **Keep authoritative state separable from rendering and session concerns.**
   Rendering stays a read-only consumer of sim state. Transport-level data
   (tokens, connections) must never be designed into the aggregate, blueprints
   or traces.
4. **Prefer plain, serializable data in state** where practical, and keep part /
   anchor identity stable, so a snapshot codec is a thin mapping when William
   writes it.
5. **Document behavior changes with golden traces.** Any change to flight,
   sail, lift or contact math lands with an updated recorded trace so
   determinism stays provable across the eventual client/server boundary.

If a proposed piece of work would start implementing the networking itself —
transport, a server loop, a replication/snapshot codec, prediction — it is out
of scope for the team and waits for William.
