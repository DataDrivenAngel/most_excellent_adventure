# Multiplayer security requirements

> **Browser-hosted voyages.** A trusted host worker now has gameplay authority. The signaling service only introduces peers. See [the WebRTC review notes](../docs/voyages.md#trust-and-resource-limits) for the changes to T1–T9, identity and connection limits. The original dedicated-server requirements below remain for comparison.

Recorded 16 December 2026 against `88895b0` on `hector/autonomous-development`. Rechecked against `91203a2`, which wires sail, lift and cargo into `src/sim.js` and adds blueprint version 2 with `material`. Rows marked **Fixed** have been closed in `src/` since, with tests; the other rows were not rechecked after `91203a2`. Owner: Security Director. Status: advisory.

These requirements apply to roadmap phases 8, 9 and 11 in [the roadmap](20261214.md). Multiplayer code merges only when it meets every **Phase 8 gate** item it touches and a test proves each one. Phase 9 and Phase 11 items gate those phases.

## Who we defend against

- A player who runs a modified client or a raw WebSocket script.
- A crew member who griefs their own crew.
- A web page on another site that opens a socket from a player's browser.

We protect session uptime, fair movement, the pilot seat, ship designs and damage, crew identity and, from Phase 11, stored inventory and the database.

## What the current code does with hostile input

Measured with a probe script against the current `src/` on Node 24. The script is not committed.

| Probe | Result | Requirement |
| --- | --- | --- |
| Helm `thrust: 50` for 10 s | **Fixed.** Was 548 m/s against 11 m/s for an honest `thrust: 1`. `step()` now clamps `thrust`, `steer` and `lift` to [-1, 1] in `sanitizeCommand` (`test/input-clamp.test.js`). | A2 |
| `NaN` or `±Infinity` in `x`, `z`, `thrust` or `steer`, or `NaN` in `lift` | **Fixed.** Positions used to become `NaN` and `step()` threw within 1 to 3 ticks. `sanitizeCommand` now turns non-finite fields into 0 (`test/input-clamp.test.js`). | A2, M4 |
| `reel: 50` on a rope | **Fixed.** The line used to pay out 50 times faster. `sanitizeCommand` now clamps `reel` to [-1, 1] and turns `NaN` into 0. | A2 |
| `attach()` with an anchor from `JSON.parse` | Throws `TypeError: index.fixed.clone is not a function`. In a tick loop this stops the session for everyone. | M3, M4, A7 |
| `massOf()`, `liftCapacity()` and `crateMass()` with the key `"constructor"`, `"toString"` or `"__proto__"` | **Fixed** with the key as `material`, crate `item` or lift pod `type`. Each used to return `NaN`. The `materials`, `LIFT` and `ITEMS` lookups now use `Object.hasOwn`, so these keys weigh as wood or count as zero (`test/parts.test.js`, `test/lift.test.js`, `test/cargo.test.js`). Blueprint version 2 saves `material`, and `assemble()` rejects unknown materials, so saved designs reach `materials` only with valid keys. Crate `contents` is not saved yet. **Open:** with the key as a part `type`, `massOf()` still returns `NaN` (`massOf({ type: "constructor" })`); only `assemble()` checks `type` against `catalog`. | B6 |
| Resubmit a blueprint of a ship with every part at 5 health | Every part returns at 100 health. `assemble()` rebuilds health, so a resubmitted design is a free repair. | B2 |
| `assemble()` on a 121-part design (7.7 KB) | 4.6 ms per call. | B3 |
| `assemble()` on a 355-part design (22.6 KB) | 50.8 to 57.8 ms per call across runs, about 3 ticks at 60 Hz. | B3 |

`src/blueprint.js` already validates well: it checks the version, uses `Object.hasOwn` against the catalog, requires integer coordinates, caps placements at 363 and checks the whole graph. `src/designs.js` writes design names with `textContent` and `new Option`. Keep both patterns.

## Phase 8 gate

### Exposure and transport

- **T1** The listener binds `127.0.0.1` by default. A `HOST` variable can override it, but its default stays `127.0.0.1`. Two-tab tests run on localhost. Hector approves any non-loopback deployment explicitly, and that deployment uses `wss://` only.
- **T2** Use `ws` 8.23.0 or later (8.23.3 is current). Recheck the version Breakout's lockfile pins when its code is ported. Fixed advisories in 2026: [CVE-2026-140009](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) (ping flood exhausts memory, fixed in 8.23.0), [CVE-2026-48779](https://github.com/advisories/GHSA-96hv-2xvq-fx4p) (tiny fragments exhaust memory, fixed in 8.21.0) and [CVE-2026-45736](https://github.com/advisories/GHSA-58qx-3vcg-4xpx) (fixed in 8.20.1).
- **T3** Set `maxPayload` to 64 KiB. The default is 100 MiB. The largest valid blueprint is about 23 KB.
- **T4** Set `perMessageDeflate: false` explicitly.
- **T5** Check the `Origin` header before completing the upgrade. Allow the published game origin and the localhost test origins. Reject others with 403. This stops other sites driving a player's browser. It does not stop scripts, which can forge the header.
- **T6** Cap connections for the whole server and for each remote address. Close a socket that has not sent a valid join within 5 s.
- **T7** Keep Breakout's heartbeat and dead-connection cleanup. Also close any socket whose `bufferedAmount` exceeds 1 MiB, so a client that stops reading cannot grow server memory.
- **T8** Rate-limit each connection with a token bucket. Drop messages over the limit and close repeat offenders with code 1008.
- **T9** The HTTP listener serves no files from disk. GitHub Pages hosts the client. A health endpoint returns status only, without versions or internal details.

### Message handling

- **M1** Parse every message inside `try`/`catch`. Require a plain object whose `type` is a string from a fixed list. Dispatch through a `Map` or an `Object.hasOwn` check. A plain `handlers[msg.type]` lookup resolves `"constructor"`, `"toString"` and `"__proto__"` to inherited values.
- **M2** Give each message type one validator. Check the exact field set, `typeof`, `Number.isFinite`, integer ranges and string lengths. Reject unknown fields. Keep the validators in one module with tests. No extra dependency is needed.
- **M3** Never pass parsed JSON into sim functions. Build `Vector3` values and internal records from validated numbers.
- **M4** An error in one message closes only that connection. It never reaches the tick loop or stops the process.
- **M5** Display text from other players, such as crew and design names, with `textContent` only. Trim names, limit their length and remove control and bidirectional override characters.
- **M6** When the client gains a socket, add a `<meta http-equiv="Content-Security-Policy">` tag that limits `connect-src` to the game server. GitHub Pages cannot set response headers.

### Authority and helm input

- **A1** Clients send intents only: movement axes, jump, reel, helm axes, helm requests and a grapple target ID. The server ignores any client pose, velocity, health, damage, time or step size.
- **A2** Reject non-finite values in `x`, `z`, `thrust`, `steer`, `lift` and `reel` before calling `step()`. Clamp `thrust`, `steer`, `lift` and `reel` to [-1, 1]. Scale the `x`/`z` vector down to length 1, keeping its direction, rather than clamping each axis: after camera rotation, honest diagonal input reaches about 1.41 on one axis. The network validator rejects a message with a non-finite field. The sim may also turn non-finite values into 0 as a second layer. `step()` now turns non-finite fields, including `x` and `z`, into 0 and clamps the helm and reel fields, so the sim layer is in place; the network validator must still reject such messages. Clamping inside `fly()` as well is a sound second layer. That is the Lead Engineer's decision.
- **A3** One pilot per ship. The server holds the helm lease and accepts helm input only from its holder. Today `toggleHelm()` flips one shared `state.piloting`, so the sim needs per-crew state first.
- **A4** Each input carries a sequence number that strictly increases per connection. Drop repeats and old numbers. Apply at most one input per player per tick, so flooding inputs cannot add extra steps. Hold at most 30 queued inputs (0.5 s).
- **A5** The server steps the sim on its own clock, never on client timestamps.
- **A6** Release the helm and zero thrust, steer and lift when the pilot disconnects or sends no input for 2 s.
- **A7** For grapples, the client names a target. The server recomputes reach (24 m, `MAX_RANGE`) and line of sight from its own world. It never accepts a client world point as an anchor. Today the client raycasts the `{fixed}` point, and `attach()` checks only its distance, not whether it lies on an island or a part. This applies as soon as player movement is shared.
- **A8** Message handlers only validate and queue. Helm toggles, grapple attach and release, ladder climbs and installs change state inside the tick, through the same validation as inputs. Apply at most one of each per player per tick. Today these run outside `step()`.

### Identity, reconnect and seat reclaim

- **I1** The server assigns crew, ship and seat IDs. Clients never choose them.
- **I2** On join, the server issues a reconnect token of 32 bytes from `crypto.randomBytes`. The client keeps it in `sessionStorage`, so two tabs get two identities, and sends it in the first message. Never put it in a URL, because proxies and logs record URLs.
- **I3** The token expires with the seat's grace period and changes on each successful reclaim.
- **I4** One live connection per identity. A successful reclaim closes the older socket first and creates no new craft or crew record.
- **I5** A reclaim does not return the helm if the lease expired or another crew member holds it.
- **I6** Rate-limit failed reclaim attempts per remote address.
- **I7** The reconnect token is a session handle, not an account. For Phase 11 durable identity, use an established sign-in provider through a maintained library. Do not store passwords.
- **I8** Keep reconnect tokens and connection records outside sim state. Build snapshots from an explicit list of fields, never by serializing the whole state, so a snapshot cannot carry another player's token.

### Starting limits

Tune these with the Phase 9 and Phase 14 measurements.

| Limit | Starting value |
| --- | --- |
| Connections per server / per address | 64 / 4 |
| Join deadline after connect | 5 s |
| Message size | 64 KiB |
| Messages per connection | 120 per s, burst 240 |
| Blueprint or build submissions | 1 per 2 s, edit permission only |
| Unsent data per connection | 1 MiB |
| Queued inputs per player | 30 |
| Helm lease without input | 2 s |
| Seat grace period | 60 s |
| Failed reclaims per address | 5 per minute |

Log every tick longer than 16.7 ms with its cause.

## Phase 9 gate: shared construction

- **B1** Run `assemble()` on every client blueprint. Broadcast the server's own `blueprint(parts)` output, never the client's JSON.
- **B2** Health and damage stay on the server. When an edit is accepted, carry health over by part ID. Repairs follow the game's repair rules, not resubmission.
- **B3** A 355-part design takes 50.8 ms to validate. Before Phase 9, either validate outside the tick loop in a worker thread or make `assemble()` faster, and keep the submission limit above. Measure again on the server host.
- **B4** Build commands carry the server's blueprint revision. The server assigns revisions. A stale revision gets a fresh blueprint.
- **B5** Edit permission is server state: one crew member, while moored. Reject and count other edits.
- **B6** Look up every data-keyed table with `Object.hasOwn`, as `assemble()` already does for `type` and engines. This covers `materials` in `hull.js`, `LIFT` in `lift.js` and `ITEMS` in `cargo.js`. The builder passes its material choice through `cleanMaterial()` in `src/ui-input.js`, and blueprint version 2 checks `material` with `typeof` and `Object.hasOwn`. `materialOf()`, `LIFT` and `ITEMS` now use `Object.hasOwn` too. When crate `contents` or other new fields join the saved or shared format, the validator must reject unknown keys and non-finite or negative quantities.

## Phase 11 gate: persistence

- **P1** Run PostgreSQL 15 or later and apply minor releases. PostgreSQL 14 support ended on 12 November 2026.
- **P2** The database is never reachable from the internet. Listen on localhost or a private network. In containers, publish no port or publish to `127.0.0.1` only.
- **P3** Use `scram-sha-256`. Allow `trust` only for a local socket in development. Use TLS when the database is on another host.
- **P4** Read credentials from the environment or a secret store. In compose files, use `${PGPASSWORD:?set in .env}`. Keep `.env` out of Git.
- **P5** The game's database role can only read and write game tables. Migrations run under a separate role. Neither is a superuser.
- **P6** Use parameterized queries (`$1`) only. Store blueprints as JSONB from the server's re-serialization.
- **P7** Run inventory transfers and salvage claims in one transaction with row locks or a unique claim key, so a retry or reconnect cannot duplicate items. Test with concurrent transfers.
- **P8** Encrypt backups, set a retention period and test restoration.
- **P9** Store as little personal data as possible. Keep remote addresses only in short-lived logs.

## Logging

- **L1** Never log reconnect tokens or full message bodies. Log the type, size, reason and connection ID.
- **L2** Count rejected messages by reason. Report the counts with the Phase 9 tick cost, correction distance and bytes per player.

## Dependency review

`npm audit` against the public registry finds 0 vulnerabilities. Every `resolved` URL in `package-lock.json` points to `registry.npmjs.org`. No package has an install script.

| Package | Use | Pinned / latest | Known advisories | Requirement |
| --- | --- | --- | --- | --- |
| `three` | Client renderer, vendored | 0.180.0 / 0.187.0 | Two, fixed by 0.137.0 | None now. CI already compares `vendor/` with the npm build. |
| `@biomejs/biome` | Lint and format, development only | 2.3.8 / 2.6.11 | None | None now. |
| `ws` | Server transport (planned) | none / 8.23.3 | Four since 2024, latest fixed in 8.23.0 | T2 |
| `@dimforge/rapier3d-compat` or `-deterministic-compat` | Physics (planned) | none / 0.21.0, Apache-2.0 | None | Pin an exact version. Vendor it with the same CI comparison as `three`. Choose the deterministic build if the Architect's ADR needs identical replays across machines. |
| `pg` | Database driver (planned) | none / 8.23.1 | One, fixed by 7.1.2 | Current 8.x. |
| Node.js | CI and server runtime | CI uses 22 | Node 22 support ends 30 April 2027 | Run the server on 24 or 26. Move CI off 22 before April 2027. |
| GitHub Actions | CI | `checkout@v4`, `setup-node@v4` by tag | None | Pin actions to commit SHAs. Set `persist-credentials: false`. Enable Dependabot for npm and actions. |

### Registry leak risk

The development machine sends npm requests to a private company registry by default. `npm install ws` would write that registry's URLs into `package-lock.json`. They would be published in this repository, and GitHub CI cannot reach them. Before anyone adds a dependency:

1. Add a project `.npmrc` with `registry=https://registry.npmjs.org/`.
2. Add a CI step that fails if any `resolved` URL in `package-lock.json` points elsewhere.
3. Run `npm audit --registry=https://registry.npmjs.org/` locally until the `.npmrc` lands.

## Open items

- The Breakout repository is not publicly reachable. `git clone` returns "Repository not found", and it is not among the owner's public repositories. Its server and client code have not been reviewed. Review `src/server/index.js` and `src/client/client.js` against this list before porting.

## Tests that prove the Phase 8 gate

Run each test with `node --test` and an in-process server on `127.0.0.1`, port 0. After each hostile client, a second, honest client must keep receiving ticks.

1. Malformed JSON, a non-object, an unknown `type` and `type: "constructor"`.
2. A 65 KiB message.
3. Movement, helm and reel input with `NaN`, `Infinity` and `1e9`.
4. 1,000 inputs or helm toggles in one tick. The server applies one.
5. Helm input from a crew member who is not the pilot.
6. A grapple message carrying a world point.
7. A pilot disconnects mid-turn. The ship stops receiving thrust within 2 s.
8. Ten quick reconnects with the same token. One craft and one crew record remain.
9. A reclaim with a used or expired token.
10. An upgrade request from a foreign `Origin`.
11. A client that stops reading. The server closes it at the buffer limit.
