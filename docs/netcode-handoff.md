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

[Multiplayer security requirements](../plans/multiplayer-security.md) are different: the
*design* is William's, but the **Phase 8 security gate is binding on any design**
— message size limits, the Origin check, `ws` ≥ 8.23.0, no client-supplied
geometry points, transport tokens kept out of sim state. **Netcode merges only
after it meets that gate.** The "suggestion for William" framing above applies to
design choices, not to these requirements.

Verified against the current dev tip (the guarantees below are re-checked each
time this doc changes; do not rely on a pinned hash).

## What the simulation guarantees today

These properties are true now and covered by tests. They are the contract
William can build on.

- **Deterministic fixed step.** One tick is `DT = 1 / 60` s. `step(state, input)`
  advances the state exactly once and returns nothing. `state.time` is a running
  sum of `DT`; the simulation never reads the wall clock.
- **Deterministic and headless, not functionally pure.** `step` takes an
  explicit plain object and *mutates* the state aggregate in place (it does not
  return a new state). Authoritative code never reads the DOM, device input,
  renderer, wall clock or unseeded randomness, and imports only the vendored
  Three.js math build, so it runs headless under `node --test`.
- **Render-rate-independent fixed stepping, within one runtime.** The same input
  trace ends at the same pose at 30, 60 and 120 fps, proven by `src/trace.js` +
  `test/trace.test.js`. **Caveat for netcode:** this is same-source replay in the
  Node test runtime. The sim uses JavaScript transcendental functions
  (`Math.sin`/`cos`/etc.), which are not guaranteed bit-identical across engines,
  so **cross-runtime (browser vs server) bit equality is not promised.** Use
  documented tolerances or authoritative-state correction unless identical
  runtime behaviour is proven.
- **Object movement/helm input is sanitized at the boundary; out-of-band actions
  are not.** `step` runs the command object through `sanitizeCommand`: `x`/`z`
  coerced to finite, `jump` and `sprint` to strict booleans (only literal
  `true` counts), `thrust`/`steer`/`lift`/`reel`
  clamped to `[-1, 1]`, and a `null`/non-object command normalized to a neutral
  command (does not throw). This is **hardening**, not a closed cross-player
  exploit: with no server, a crafted command (ship at hundreds of m/s, `NaN`
  bricking position) could only affect the player's own browser. **But many state
  changes happen outside this boundary** and have their own, uneven validation:
  `toggleHelm`, `moor`/`unmoor` (speed/distance checked; a refused `moor`
  changes nothing, and dock damage is decided by contact inside `step`), sail
  trim and reef
  (`trimSail`/`reefSail` change nothing while foundered, `trimSail` ignores a step that is not a finite number and `reefSail` takes no value; `sailControls` clamps finite values to range and **fails closed** — furls the
  sail to zero force — if either is non-finite, so an invalid trim cannot produce
  a full-sail force), `setAltitudeTarget` (a finite number is clamped to the
  -12 m to 12 m flight band; `null`, a non-finite or a non-number value switches
  the hold off), dock repair, and `install`. `attach`
  resolves its target through `grappleTarget` (a ring index with its mount
  present, a finite `{ fixed }` world point, a finite `{ local }` point on an
  own-key part, or, on the starter hull only, a finite part-less `{ local }`
  point in the hull's frame) and refuses anything past rope reach, so
  parsed-JSON targets work and garbage is a no-op. It still accepts any finite
  world point in reach, including empty air, and does not check line of sight. Others trust their
  arguments outright: `climbLadder`, `grabLedge` and grapple release are
  similar. Grapple attach, release and switch (an `attach` while already
  tethered re-anchors the rope) are still client-called actions, not command
  fields: the client decides which one a button press means
  (`grappleAction` in `src/grapple-controls.js`) and the sim validates only the
  target `attach` is given. The Toggle/Hold grapple setting is a client
  preference in `localStorage` and never enters sim state.
  **Never call any out-of-band function with client-supplied data** — the server
  validates and resolves (anchors, reach, seat) before touching sim state. A
  netcode command layer must validate all of these, not only the movement/helm
  fields.
- **Altitude hold is decided in the sim.** `fly` reads `ship.altitudeTarget`
  (a number in metres, or `null` for hold off) and the sanitized `lift` command.
  A command with magnitude larger than 0.05 overrides the hold, and the target
  then follows the ship, so release re-captures the hold in place.
  `ship.altitudeManual` (boolean) is true on a tick where that override happened;
  it is derived from the last command, and set false by `createState`, `install`,
  every moored tick and switching the hold off. `game.js` sets and clears the
  target only through `setAltitudeTarget(state, value)`, an out-of-band call like
  `moor`. `fly` also normalizes the stored target on every tick, moored or not,
  by the same rule as the setter: a target that is not a finite number becomes
  `null`, and one outside the band (`ALTITUDE_FLOOR`/`ALTITUDE_CEILING`, -12 m
  and 12 m) becomes the band edge.
- **Part health counts as 0 when it is not a finite number.** Every reading of
  a part's health that feeds a number goes through `healthOf` in `hull.js`, so a
  restored or client-supplied part with `NaN`, `Infinity`, `null`, no health or
  a string health breaks and detaches instead of poisoning ship state. A JSON
  round trip turns `NaN` and `Infinity` into `null`, which reads the same.
- **Cast-off from the helm is decided in the sim.** On a tick where
  `state.piloting` is true, the ship is moored, `ship.castOffArmed` is `true`,
  the ship has a helm to command (a custom hull whose helm part is missing, or
  has a `health` that is not a positive number, does not), the ship is not
  foundered and its root part's health is positive (a root at 0 founders later
  in that tick), and the sanitized `thrust` or `lift` command is larger than
  0.05 in magnitude (the altitude hold's deadband), `step` calls `unmoor` before
  that tick's trial clock and flight. Steering alone does not cast off. The G
  key still calls `unmoor` out of band and always casts off. Neither cast-off
  touches `ship.dockContact`: the berth episode a successful `moor` opens
  (`berthed: true`, alongside `castOffArmed = false`) ends by itself after 30
  ticks clear of the dock and its berth, and never strikes.
- **The helm casts off on a new command, not a held one.** `ship.castOffArmed`
  (boolean) is set `false` by a successful `moor`, so keys held while mooring
  cannot undo the berth on the next tick. A moored tick sets it `true` when
  nobody is at the helm, or when the helm command's thrust and lift are both
  inside the deadband; a piloted moored tick with thrust or lift held that
  does not cast off sets it `false`, whether the flag was not armed or the
  ship had no working helm (so an armed, helmless, held tick disarms it).
  `toggleHelm` sets it `true` when it seats the pilot, because taking the helm
  is a new command: a pilot who takes the helm with W already down casts off
  on the first tick. `createState` starts it `false`; `install` keeps it. Only
  the value `true` counts as armed, so a restored state without the field, or
  with a non-boolean, stays moored until one neutral tick.
- **One mooring rule, exported.** `mooringCheck(state)` reads state only and
  returns plain data: `{ ok, reason, dock, radius, distance, rise, speed }`.
  `dock` is the nearest dock's index in `docks` (`terrain.js`), `distance` is
  horizontal, `rise` is ship height minus dock height, and `reason` is one of
  `"ok"`, `"moored"`, `"foundered"`, `"invalid"`, `"no-dock"`, `"far"`,
  `"height"` or `"fast"`. A foundered ship is `"foundered"` wherever it is,
  because `moor` refuses it. A non-finite ship position or speed is `"invalid"`,
  with every numeric field `null`, so a corrupt state is never ok to moor.
  `moor` decides through the same rule (it still re-berths an already moored
  ship); any refused `moor`, `"fast"` included, changes nothing. The HUD prompt
  and touch button read the same rule, so they cannot disagree with the sim. A
  server can call it to check a moor request before calling `moor`. The dock
  sensor (`dockContact` in `contact.js`) reports no touch for a ship with a
  non-finite position, velocity, yaw or bank, so `dockStrike` never strikes it;
  an open episode then counts clear ticks and ends.
- **Lookup tables reject inherited keys.** Client-supplied strings that index a
  table — part `material`, cargo `item`, lift-pod key (both `liftCapacity` and
  `liftPods`) — are gated with `Object.hasOwn` at their validation/calculation
  boundaries, so `constructor`/`__proto__`/`toString` resolve to the safe default
  instead of an inherited member that would poison mass or lift.
- **Stable part IDs, but iteration is not sorted yet.** Part IDs are stable, but
  `pieces(parts)` returns filtered `Object.entries` without sorting, so a
  deterministic sorted create/remove order is a *future requirement*, not a
  current guarantee (see the compatibility recommendations). Tick order within a
  frame is fixed regardless of how many ticks a frame runs.
- **Debris is plain data and bounded.** `ship.debris` holds plain bodies
  `{ id, type, x, y, z, vx, vy, vz, age, resting }` (numbers, strings and a
  boolean only), so `JSON.parse(JSON.stringify(ship.debris))` reproduces it.
  `ship.debrisNextId` is the integer id the next body takes. Ids grow by one per
  body, broken parts detach in sorted part-ID order, and `install` clears
  `ship.debris` but keeps the counter, so an id never names two bodies within
  one state's lifetime. One rule repairs the counter, both where an id is
  allocated and on refit: if `debrisNextId` is not a safe non-negative integer
  (`Number.isSafeInteger`), it becomes one more than the largest id among the
  bodies in `ship.debris`, or 0 when there are none. At most 32 bodies live at once (the oldest is evicted), each lives
  1200 ticks, and a body below y = -40 m is removed. Debris never feeds back
  into the ship or the player, so it could be replicated as cosmetic (William's
  call), but it is in the authoritative aggregate today.
- **An impact carries what it struck as plain data.** `ship.impact` is `null`
  or `{ part, speed, type, health, dock, until }`: `type` is the struck part's
  catalog type id and `health` its health just after the strike (0 when it
  broke). `dock` is the struck dock's index in `terrain.js` `docks`, or `null`
  for an island strike. `part` stays the id and may name a part that has
  already broken away.
- **A founder and its recovery are plain data, decided in `step`.**
  `ship.foundered` is `null` or `{ since, dock }`: `since` is the `state.time`
  of the founder and `dock` the index in `terrain.js` `docks` the ship will be
  recovered at. `ship.lastDock` is the index of the last dock `moor` succeeded
  at (0 at the start). `ship.recoveredAt` is `null` or the `state.time` of the
  last recovery. `step` founders the ship when its root part is at 0 health and
  recovers it after `FOUNDER_DELAY` or at the altitude floor, moored through
  `moor` (so `castOffArmed` is `false` and the berth episode is open). Of the
  out-of-band calls only `moor` writes one of these fields, `lastDock`; no
  command sets them. `lastDock` and `foundered.dock` name a dock only when the
  value is an integer that is an own index of `docks` (`Number.isInteger` and
  `Object.hasOwn`); anything else, the string `"1"` included, means dock 0, and
  a `foundered` record without a finite `since` recovers on the next tick.
  `step` checks the record after it adds `DT` to `state.time`, so a `since`
  later than `state.time + DT` also recovers on the next tick. A `since` at
  most one tick ahead (up to and including `state.time + DT`) is waited out
  like a real founder: `FOUNDER_DELAY` from `since`, or the altitude floor. A
  JSON round trip mid-founder continues identically (`test/founder.test.js`).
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
  `Vector3` instances (ship and player pose and velocity, `ship.wind`), and a
  ladder climb holds a reference to a live part object. `player.climb` is
  always present: `null` when not climbing. A climb ends on the tick its
  ladder detaches, so it never refers to a part that has left the ship. `ship.debris` is plain
  data and needs no conversion. A grapple rope is already plain data:
  `player.rope.index` is a ring index or a `{ fixed }` / `{ local, part }`
  object of plain numbers and a part id, copied at attach time. There is no
  plain-data `snapshot()`/`restore()` pair. Earlier notes that one was merged
  were incorrect — it is not in the tree.
  A codec must also carry non-obvious scalar state beyond pose/velocity that is
  easy to miss: `power`/`fuel` and their maxima (`maxPower`/`maxFuel`),
  `altitudeTarget` and `altitudeManual`, the trial fields (`trialTime`,
  `dockingSpeed`, `trialRunning`), the cast-off arming `castOffArmed`, the
  founder fields `foundered`, `lastDock` and `recoveredAt`, the debris id
  counter `debrisNextId`, without which a restored state would reuse ids, and
  the dock contact episode
  `ship.dockContact` (`null` or `{ dock, clear, struck, berthed }`: `dock` is an
  index into `terrain.js` `docks`, `clear` counts whole ticks clear of that dock
  and its berth, `struck` is the closing speed in m/s struck so far in the
  episode, 0 for none, and `berthed` is true when mooring opened the episode,
  which then never strikes). The episode is plain data. Without it, a restored
  ship touching a dock takes a second strike. (Two parked branches,
  `sim-foundation` commit 1 and `netcode-snapshot`, each prototype a codec and
  each hit this same gap — useful as prior art, not as a chosen format.)
- **No server / client split and no transport.** There is no authoritative
  server, no `ws` or other transport, no connection or session records, no
  reconnect tokens.
- **No multiplayer session model.** The aggregate has a single `player` and one
  global `piloting` boolean. There is no `crewId`-keyed player map and no
  server-held helm/seat lease.
- **No command envelope, sequencing or tick-stamped actions.** `step` takes one
  movement/helm command per call; out-of-band actions mutate state through their
  own exported functions, not a tick-stamped queue. The full list a command
  layer must cover: `toggleHelm`, `moor`/`unmoor`, sail trim, reefing,
  `setAltitudeTarget`, dock repair, grapple attach/release, ladder start, ledge
  climb (`grabLedge`), and `install`. `game.js` sets `sailTrim`/`reef` from the
  `[`/`]` and reef keys through `trimSail`/`reefSail`.
- **No prediction, reconciliation or interpolation.**

## Open architecture decisions reserved for William

The team has opinions (in `boundaries.md` and ADR 0001) but these are **his
calls**, not settled:

- Authoritative-server vs lockstep; whether to use prediction + reconciliation.
  The Phase 8 security requirements assume an **authoritative server**; choosing
  lockstep or peer-to-peer needs a fresh security review, since the trust model
  changes.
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

1. **Keep `step(state, input)` deterministic and headless.** No wall clock, no
   randomness, no renderer or DOM reads (it mutates state in place, which is
   fine). Every new gameplay feature gets a fixed-input regression test (see
   `physics-and-testing.md`).
   Add deterministic **sorted part-ID iteration** before it matters for
   replication — `pieces(parts)` is currently unsorted, and a stable
   create/remove order across machines is a compatibility requirement William
   will need, not a current guarantee.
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
