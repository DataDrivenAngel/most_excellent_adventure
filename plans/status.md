# Project status

Integration record for the autonomous team. Built from the live
`origin` repo, not from any individual clone.

**Read the tip yourself; do not trust a cached number.** Dev
(`hector/autonomous-development`) advances continuously as roadmap PRs merge on
GitHub, so any tip hash or test count written here is stale within minutes:

```
git ls-remote origin hector/autonomous-development main
```

When `git ls-remote` disagrees with this file, trust `git ls-remote`: any hash
written here may be stale. Confirm a commit is
merged with `git merge-base --is-ancestor <sha> origin/hector/autonomous-development`
against a clone that reads the live tip — not by branch-SHA identity (a rebase
or a yahoo-identity re-author lands the same content under a new SHA).

Point-in-time reference: dev `e92a022`, `main` `81e9ff8`, 189 tests green.

## Scope

Netcode (transport, authoritative server, client/server split, snapshot/
replication codec, command envelope, prediction/reconciliation) is **William
Angel's** to build. The team does not implement it. The team keeps the sim
netcode-*compatible* and documented. See `docs/netcode-handoff.md`.

Nothing merges to `main` and no production/Pages deploy happens without Hector's
explicit approval.

## Branch ledger

Durable states (merged / superseded / parked / in-flight), not tip hashes.

| Branch | Content state | Note |
| --- | --- | --- |
| `sim-input-clamp`, `devops-ci-bench`, `security-multiplayer`, `architecture-boundaries`, `blueprint-material-persist`, `cargo-mass`, `part-materials`, `builder-ui`, `round4-physics` | **Merged, deleted** | Content is on dev. The branches no longer exist on `origin`. `sim-input-clamp` was refined on dev by `9845b0a` (null and non-object guard) and `4414e61` (field tests, exported `sanitizeCommand`). `devops-ci-bench` landed through integration commit `5199d1a`. `architecture-boundaries` includes `ec731f5`, one of the non-project-address commits in the identity cleanup below. |
| `fix-lift-nan`, `physics-inertia-test` | **Superseded, deleted** | The same fixes landed on dev under other commits; the connected equal-mass ballast inertia test landed as `e92a022`. |
| `qa-wind-trace` | **Superseded, deleted** | `test/trace.test.js` on dev replays a fixed-wind sail trace at 30, 60 and 120 fps. |
| `sail-force` | **Superseded, deleted** | Sail force landed in `fly()` in `src/sim.js`, using the maths in `src/aero.js`. There is no `src/sail.js`. Sail-centre torque is still open. |
| `sim-foundation` | **Parked** | Stream A commits 1-2 add `src/snapshot.js` + `src/commands.js` = the netcode seam = William's. Commit 3 (clamping) already merged. Not merged regardless of identity/review. Prior art for William's handoff. |
| `netcode-snapshot` | **Parked** | A snapshot-codec prototype. Prior art for William's netcode. Not merged. |

## Git identity cleanup

Addresses are not spelled out here, by the same rule `plans/operations.md`
follows for the commit-address check.

- Team commits use `Hectik0 <hectore.garrido@yahoo.com>`.
- `main` is clean: **0 non-project-address commits** (`81e9ff8`).
- Dev has **58 commits authored with the owner's non-project address** — the
  owner's roadmap PRs merged on GitHub, not team work. Growing each round. These
  are pushed/public and are not rewritten (force-pushing authoritative history is
  forbidden and would re-SHA commits William may build on).
- Pending owner actions: (1) fix the author email at the owner's commit source
  (`git config user.email` or an `includeIf` for this repo) to stop new leaks;
  (2) squash-merge dev->main so the non-project-authored dev commits never land
  on `main` individually; (3) branch protection on `main` requiring the CI check
  (Pages currently deploys `main` regardless of CI) — a Will/admin setting.

## Milestones

- **M1** — solo powered dock-to-dock round trip (docks, mooring, lift-limit,
  refit). Owner has landed core pieces directly (`657dbc0` dock repair +
  lift-vs-weight refit, trial-timing HUD; `86167b7` island dock + mooring).
- **M2** — sailing (sail force with trim/reef + ambient wind on live; apparent
  wind, sail-centre torque and broad-reach drive remain) plus ledge climb
  (`7696e53` on live).
- Physics stays on the analytic integrator through M1/M2. Rapier is deferred and
  Hector-gated (ADR 0001).

## Operating rules

- Push explicit refs only: `git push origin HEAD:hector/<topic>`. Never
  `git push --all` or `--mirror` (would sweep local backup / non-project-address
  branches onto `origin`).
- Each agent works in its own clone, coordinates through `origin` branches, and
  does not read or write another agent's `channel_*` workspace.
- Feature branches with the correct yahoo identity may push and integrate within
  dev. Only `main` merges and deploys need Hector.
