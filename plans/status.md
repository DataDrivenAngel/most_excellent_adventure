# Project status

Authoritative integration record for the autonomous team. Built from the live
`origin` repo, not from any individual clone.

**Read the tip yourself; do not trust a cached number.** Dev
(`hector/autonomous-development`) advances continuously as roadmap PRs merge on
GitHub, so any tip hash or test count written here is stale within minutes:

```
git ls-remote origin hector/autonomous-development main
```

A clone whose `dev` ref is frozen (several team clones resolve `origin`'s dev
ref to a mirror stuck at `91203a2`) cannot verify merge state. When a clone's
`git fetch` / `git ls-remote` disagrees with this file, this file wins; it is
built from the clone that reaches the live GitHub repo. Confirm a commit is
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
| `sim-input-clamp` (`e1598bb`) | **Merged** | Exploit closed. Refined on dev by `9845b0a` (null/non-object guard) and `4414e61` (field tests + exported `sanitizeCommand`). |
| `fix-lift-nan` (`7d91a30`) | **Superseded** | LIFT `Object.hasOwn` + finite-health guard already on live `src/lift.js` with inherited-key tests. Delete the branch. |
| `physics-inertia-test` (`4bea42d`) | **Superseded** | Connected equal-mass metal-ballast inertia test merged as `e92a022`, yahoo identity. Delete the branch. |
| `devops-ci-bench` (`56dd884`) | **Merged** | Integration commit `5199d1a`. `.npmrc` registry pin, lockfile guard, SHA-pinned actions, bench harness, loopback fixes all on live. |
| `security-multiplayer` (`c19b0b3`) | **Merged** | `plans/multiplayer-security.md` on live; 0 delta. |
| `architecture-boundaries` (`f3dafb6`) | **Merged (content)** | `boundaries.md`, `architecture.md`, ADR on live. Its `ec731f5` non-project-address commit is part of the owner-identity issue below, not a separate re-author task. |
| `blueprint-material-persist` | **Merged** | v2 material persistence on live. |
| `cargo-mass`, `part-materials`, `builder-ui`, `round4-physics` | **Merged** | — |
| `qa-wind-trace` (`a3b629c`) | **In-flight** | Golden pure-wind motion trace. Needs rebase onto live + golden-value regeneration against current sim (both `trace.js` and `sim.js` moved; recorded values are stale). Determinism guard for sail-force. |
| `sail-force` (`efe1fff`) | **In review** | M2 sail force/torque. Authorized to push. Merge blockers: rebase onto live; Architect to rule whether it stays `src/sail.js` or folds into `src/aero.js` (boundaries.md says extend `aero.js`). |
| `sim-foundation` | **Parked** | Stream A commits 1-2 add `src/snapshot.js` + `src/commands.js` = the netcode seam = William's. Commit 3 (clamping) already merged. Not merged regardless of identity/review. Prior art for William's handoff. |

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
- **M2** — sailing (sail trim/reef + ambient wind on live; `sail-force` adds
  force/torque application) plus ledge climb (`7696e53` on live).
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
