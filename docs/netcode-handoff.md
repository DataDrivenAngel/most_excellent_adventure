# Netcode handoff

> **Historical baseline.** This document describes the single-player integration before browser hosting. For the implementation, current limitations and changed authority model, see [Private voyages](voyages.md).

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
  bricking position) could only affect the player's own browser. **But many
  state changes happen outside this boundary**, and they validate their input
  unevenly or not at all: `toggleHelm`; `moor`, which decides through
  `mooringCheck` (distance, height and speed; a refused `moor` changes nothing,
  and dock damage is decided by contact inside `step`); `unmoor`, which checks
  nothing; sail trim and reef (`trimSail`/`reefSail` change nothing while
  foundered, `trimSail` ignores a step that is not a finite number and
  `reefSail` takes no value; `sailControls` clamps finite values to range and
  **fails closed** — furls the sail to zero force — if either is non-finite, so
  an invalid trim cannot produce a full-sail force); `setAltitudeTarget` (a
  finite number is clamped to the -12 m to 12 m flight band; `null`, a
  non-finite or a non-number value switches the hold off); and dock repair
  (`repairPart` in `parts.js`) and `install`, which validate nothing. `attach`
  resolves its target through `grappleTarget` (a ring index with its mount
  present, a finite `{ fixed }` world point, a finite `{ local }` point on an
  own-key part, or, on the starter hull only, a finite part-less `{ local }`
  point in the hull's frame) and refuses anything past rope reach, so
  parsed-JSON targets work and garbage is a no-op. It still accepts any finite
  world point in reach, including empty air, and does not check line of sight.
  `climbLadder(state)` and `grabLedge(state)` take no caller arguments: each
  starts a climb only when the state has a ladder or a ledge in reach. Grapple
  release has no sim function: browser code sets `player.rope` to `null`
  (`grapple` and the Space key in `game.js`). Grapple attach, release and switch
  (an `attach` while already tethered re-anchors the rope) are still
  client-called actions, not command fields: the client decides which one a
  button press means (`grappleAction` in `src/grapple-controls.js`) and the sim
  validates only the target `attach` is given. The Toggle/Hold grapple setting
  is a client preference in `localStorage` and never enters sim state. `install`
  does more than swap the parts: it clears `impact`, the debris bodies,
  `altitudeManual`, the rope and any climb, and refills `power` and `fuel` to
  the new design's maxima, so a refit is also an energy reset. Known gaps a
  server must close: `unmoor` on a ship that was never moored still starts a
  trial run (`trialRunning` turns true); `repairPart` takes an inherited key as
  a part id, so `"__proto__"` sets `health` on `Object.prototype`; `install`
  keeps the caller's parts object by reference, so the caller's later edits
  reach live state; and `install` accepts any part type: an unknown type makes
  the next `step` throw, and an inherited name such as `"constructor"` makes the
  mass NaN, and `step` throws once the ship flies (a moored ship with such a
  piece keeps stepping). **Never call any out-of-band function with
  client-supplied data** — the server validates and resolves (anchors, reach,
  seat) before touching sim state. A netcode command layer must validate all of
  these, not only the movement/helm fields.
- **Altitude hold is decided in the sim.** `fly` reads `ship.altitudeTarget` (a
  number in metres, or `null` for hold off) and the sanitized `lift` command. A
  command with magnitude larger than 0.05 overrides the hold, and the target
  then follows the ship, so release re-captures the hold in place.
  `ship.altitudeManual` (boolean) is true on a tick where that override
  happened; it is derived from the last command, and set false by `createState`,
  `install`, every moored tick, switching the hold off and helm loss
  (`recoverPilot`, when the pilot is set down). `game.js` sets and clears the
  target only through `setAltitudeTarget(state, value)`, an out-of-band call
  like `moor`. `fly` also normalizes the stored target on every tick, moored or
  not, by the same rule as the setter: a target that is not a finite number
  becomes `null`, and one outside the band (`ALTITUDE_FLOOR`/`ALTITUDE_CEILING`,
  -12 m and 12 m) becomes the band edge.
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
  returns plain data:
  `{ ok, reason, kind, dock, radius, distance, rise, speed, anchor }`. `kind`
  is `"dock"` when the ship is inside a dock's berth, `"shore"` when it is
  outside every berth with an island's shore in reach, else `null`. At a dock,
  `dock` is its index in `docks` (`terrain.js`), `radius` its berth radius,
  `distance` horizontal to its centre, `rise` ship height minus dock height,
  and `anchor` a fixed legacy `{ x, y, z }` point, the top of the dock's old
  post, which nothing draws or ties to. At a shore, `dock` is `null`,
  `radius` is the shore reach (6 m), `distance` the hull's gap to
  the rim, `rise` ship height minus the ground at the anchor, and `anchor` the
  shore point. With `kind` `null` (`"far"`), the numbers are the nearest
  dock's and `anchor` is `null`. `reason` is one of `"ok"`, `"moored"`,
  `"foundered"`, `"invalid"`, `"no-dock"`, `"far"`, `"height"` or `"fast"`. A
  foundered ship is `"foundered"` wherever it is, because `moor` refuses it. A
  non-finite ship position or speed is `"invalid"`, with every numeric field,
  `kind` and `anchor` `null`, so a corrupt state is never ok to moor. `moor`
  decides through the same rule (it still re-berths an already moored ship);
  any refused `moor`, `"fast"` included, changes nothing. The HUD prompt and
  touch button read the same rule, so they cannot disagree with the sim. The
  prompt also reads `ship.dockContact`: while a berthed episode is open it
  holds back the refusal hints, so a client needs that field to show the
  same line. A server can call it to check a moor request before calling
  `moor`. The dock sensor (`dockContact` in `contact.js`) reports no touch for
  a ship with a non-finite position, velocity, yaw or bank, so `dockStrike`
  never strikes it; an open episode then counts clear ticks and ends. That is
  true of the dock rule alone. `step` never refuses a non-finite ship or player
  pose; only the dock sensor and the debris spawner skip one. At the start of
  every tick it calls `groundAt` with the
  player's x and z (the previous-floor lookup), and `groundAt` returns null when
  x or z is infinite and otherwise throws when either is NaN. While a ship stays
  moored, at a dock or a shore, `fly` puts it back on its berth with zero
  velocity and zero turn rate every tick, whatever its position (the moored
  branch of `fly`), but it leaves yaw, bank and the bank rate (`rollRate`) as
  they are. The bank rate counts as part of the pose. What `step` then does
  depends on what the player aboard is doing, on the hull and on whether the
  ship is moored, cast off or foundered: it may throw on the first tick or a
  later one, keep stepping with the player's position or velocity non-finite,
  or carry on finite once the berth, or the recovery of a wreck below the
  altitude floor, has put the ship back.
  A player who is not aboard, such as one standing ashore near the ship, can
  throw too. `test/non-finite-pose-record.test.js` records today's outcome for
  each thing a player aboard can be doing on such a ship, and for a player
  ashore; it describes the code, not a rule to keep. A server must refuse a
  non-finite pose before stepping; nothing in the sim does that today.
- **Some lookup tables reject inherited keys.** Client-supplied strings that
  index a table — part `material`, cargo `item`, lift-pod key (both
  `liftCapacity` and `liftPods`) — are gated with `Object.hasOwn` at their
  validation/calculation boundaries, so `constructor`/`__proto__`/`toString`
  resolve to the safe default instead of an inherited member that would poison
  mass or lift. Other lookups are not guarded, among them the part id in
  `repairPart`, the `catalog[p.type]` lookups in `massOf` (`hull.js`),
  `massHeight` (`parts.js`), `energyCapacity` (`sim.js`) and `buildColliders`
  (`contact.js`), and the part id in the exported `anchor` (`sim.js`), which
  `attach` and `step` reach only through `grappleTarget`. Only `assemble`
  (`blueprint.js`) validates a part type before it reaches the sim, so a loaded
  design is safe and a parts object passed straight to `install` is not.
- **Stable part IDs; part iteration is sorted in two places only.** Part IDs are
  stable. `pieces(parts)` (`hull.js`) returns filtered `Object.entries` in
  insertion order without sorting. Every loop over parts, through `pieces` or
  `Object.values`, follows insertion order, except two that sort by part ID:
  `detachBroken` (broken parts detach in sorted order) and `nearestFooting` (the
  deck square a pilot is set down on). So float sums over parts (mass and centre
  in `stats`, for example) follow insertion order. A sorted create/remove order
  everywhere is a compatibility requirement for replication, not a current
  guarantee. Tick order within a frame is fixed regardless of how many ticks a
  frame runs.
- **Debris is plain data and bounded.** `ship.debris` holds plain bodies
  `{ id, type, x, y, z, vx, vy, vz, age, resting }` (numbers, strings and a
  boolean only), so `JSON.parse(JSON.stringify(ship.debris))` reproduces it.
  `ship.debrisNextId` is the integer id the next body takes. Ids grow by one per
  body, broken parts detach in sorted part-ID order, and `install` and a
  recovery clear `ship.debris` but keep the counter, so in a state that starts
  from `createState` ids do not repeat in practice. One rule repairs the counter,
  both where an id is allocated and on refit (`repairDebrisId` in `debris.js`):
  if `debrisNextId` is not a safe non-negative integer (`Number.isSafeInteger`),
  it becomes one more than the largest safe id among the bodies in
  `ship.debris`, or 0 when there are none. Known gaps for a hand-built or
  restored state: a counter of exactly 2^53 - 1 or 2^53 - 2 is still safe, so it
  is used, but within two bodies the counter passes `Number.MAX_SAFE_INTEGER`,
  and later bodies take 2^53 while the body with id 2^53 - 1 is live. After it
  leaves, ids restart at one past the largest safe id still live, which can
  reuse 2^53 - 1, or at 0. And a refit or a recovery with a corrupt counter
  resumes at 0, because each clears the bodies before the repair runs, so new
  bodies reuse ids that earlier bodies had. At most 32 bodies live at once (the
  oldest is evicted), each lives 1200 ticks, and a body below y = -40 m is
  removed. Debris never feeds back into the ship or the player, so it could be
  replicated as cosmetic (William's call), but it is in the authoritative
  aggregate today.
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
  at (0 at the start); a shore moor leaves it. A recovery writes a dock berth,
  `kind` `"dock"` with that dock's legacy `anchor` (the old post top).
  `ship.recoveredAt` is `null` or
  the `state.time` of the last recovery. `step` founders the ship when its
  root part is at 0 health and recovers it after `FOUNDER_DELAY` or at the
  altitude floor, moored through `moor` (so `castOffArmed` is `false` and the
  berth episode is open). Of the out-of-band calls only `moor` writes one of
  these fields, `lastDock`; no command sets them. `lastDock` and
  `foundered.dock` name a dock only when the value is an integer that is an own
  index of `docks` (`Number.isInteger` and `Object.hasOwn`); anything else, the
  string `"1"` included, means dock 0, and a `foundered` record without a finite
  `since` recovers on the next tick. `step` checks the record after it adds `DT`
  to `state.time`, so a `since` later than `state.time + DT` also recovers on
  the next tick. A `since` at most one tick ahead (up to and including
  `state.time + DT`) is waited out like a real founder: `FOUNDER_DELAY` from
  `since`, or the altitude floor. A JSON round trip mid-founder continues
  identically (`test/founder.test.js`).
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
  `Vector3` instances (ship `pos`, `vel` and `wind`; player `pos`, `vel` and
  `run`; a climb's `from`, and a ledge climb's `landing`), and a ladder climb
  holds a reference to a live part object. `player.climb` is always present:
  `null` when not climbing. A climb ends on the tick its ladder detaches.
  `detachBroken` finds that climb by object identity, so a climb record that
  went through a copy, as any restore makes, is not cleared when its ladder
  breaks: a known gap. `ship.debris` is plain data and needs no conversion. A
  grapple rope is already plain data: `player.rope.index` is a ring index or a
  `{ fixed }` / `{ local }` / `{ local, part }` object of plain numbers and a
  part id, copied at attach time. There is no plain-data
  `snapshot()`/`restore()` pair. Earlier notes that one was merged were
  incorrect — it is not in the tree. A codec must also carry
  non-obvious scalar state beyond pose/velocity that is easy to miss:
  `sailTrim` and `reef`, `power`/`fuel` and their maxima
  (`maxPower`/`maxFuel`), `altitudeTarget` and `altitudeManual`, the trial
  fields (`trialTime`, `dockingSpeed`, `trialRunning`), the berth
  `ship.moored` (`null`, or `{ x, y, z, kind, anchor }`: the held position,
  `kind` `"dock"` or `"shore"`, and `anchor` a plain `{ x, y, z }` point. For
  a dock berth, `anchor` is a fixed legacy point, the old post top
  (`dockPost(i)` plus its height), which nothing draws or ties to; the rope's
  end is worked out by `mooring-layout.js` from the berth position. Only a
  shore berth's `anchor` is where the rope ends. A berth saved before shores,
  with no `kind`, is a dock, and casting off from it starts a trial. The rope
  and its anchor add no field, so a codec carries nothing new), the cast-off
  arming `castOffArmed`, the founder fields `foundered`, `lastDock` and
  `recoveredAt`, the debris id counter `debrisNextId`, without which a
  restored state would reuse ids, and the dock contact episode
  `ship.dockContact` (`null` or
  `{ dock, clear, struck, berthed }`: `dock` is an index into `terrain.js`
  `docks`, `clear` counts whole ticks clear of that dock and its berth, `struck`
  is the closing speed in m/s struck so far in the episode, 0 for none, and
  `berthed` is true when mooring opened the episode, which then never strikes).
  The episode is plain data. Without it, a restored ship touching a dock takes a
  second strike. The only clock is `state.time`, a float sum of `DT`: there is
  no integer tick. These lists are not exhaustive: `createState()` in `sim.js`
  is the full field list, including `player.grounded`, `onIsland` and `airJump`
  and the pose scalars `yaw`, `turn`, `bank`, `rollRate`, `drive`, `altitude`
  and `spin`. (Two parked branches, `sim-foundation` commit 1 and
  `netcode-snapshot`, each prototype a codec and each hit this same gap — useful
  as prior art, not as a chosen format.)
- **No server / client split and no transport.** There is no authoritative
  server, no `ws` or other transport, no connection or session records, no
  reconnect tokens.
- **No multiplayer session model.** The aggregate has a single `player` and one
  global `piloting` boolean. There is no `crewId`-keyed player map and no
  server-held helm/seat lease.
- **No command envelope, sequencing or tick-stamped actions.** `step` takes one
  movement/helm command per call; out-of-band actions change state through their
  own exported functions or by direct writes, not through a tick-stamped queue.
  The full list a command layer must cover, from the browser code today: in
  `game.js`, the sim calls `toggleHelm` (E, the touch Helm button and the
  Shipyard's **Take the helm** button), `moor` and `unmoor` (G and the touch
  **Moor** / **Cast off** button; `moor` also runs at spawn and on reset),
  `setAltitudeTarget`, `repairPart` (H), `attach` (right click, F, the touch
  Grapple button and a touch or pen tap on a ring marker), `climbLadder` and
  `grabLedge` (C and the touch Climb button), and `trimSail` and `reefSail`
  (the `[`/`]` and T keys, which change `sailTrim` and `reef`); the direct
  writes: the rope release (`player.rope = null`, from right click, F, Space,
  the touch button, and in Hold mode the button's release, a pause or the
  window losing focus), the ambient wind (`ship.wind`,
  at spawn and on reset) and a reset that replaces the whole state with
  `createState()`; in `refit.js`, `install` on Apply, which takes the draft as
  it is, including the `health` of 100 that **Repair all** writes to every draft
  part in browser code; and in the development playground (`playground.js`), the
  player's start pose and `onIsland`, rope release, `attach`, and a reset that
  replaces `player` and `ship` and sets `time` and `piloting`. A cast-off by
  thrust or lift at the helm is decided inside `step`, so it is not on this
  list.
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
- Where blueprint validation runs. `assemble` (`blueprint.js`) took about 20 to
  60 ms to validate a 355-part design (about 22.6 KB) on a loaded desktop, one
  to several ticks at 60 Hz, so it must not run synchronously inside the tick
  loop — but whether that lives in a worker, an optimized validator or elsewhere
  is open.

## How the team keeps things compatible (without building netcode)

So William inherits a clean seam rather than a tangle:

1. **Keep `step(state, input)` deterministic and headless.** No wall clock, no
   randomness, no renderer or DOM reads (it mutates state in place, which is
   fine). Every new gameplay feature gets a fixed-input regression test (see
   `physics-and-testing.md`). Add deterministic sorted part-ID iteration before
   it matters for replication (see **Stable part IDs** above).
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
