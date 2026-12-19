# Operations: setup, CI, release, rollback, benchmarks

## Reproducible setup

Requirements: Git, Node 22 or newer (CI uses 22; 24 also works), npm 10 or newer.

```bash
git clone https://github.com/DataDrivenAngel/most_excellent_adventure.git
cd most_excellent_adventure
git checkout hector/autonomous-development   # development base; main is behind it
git config core.autocrlf false                # required on Windows, see below
npm ci
npm run check                                 # Biome + node --test, expect all green
```

Line endings: `.gitattributes` on the development branch forces LF. On Windows with
`core.autocrlf=true`, a checkout made before `.gitattributes` exists contains CRLF files and Biome
reports every file. Set `core.autocrlf false` before the first checkout. If a tree is already
CRLF, set the option and re-clone. Do not discard a tree that has uncommitted work.

Play locally with `python3 -m http.server 4173 --bind 127.0.0.1` and open http://localhost:4173/. No build step.

## CI

`.github/workflows/check.yml` runs on every push and pull request: `npm ci`, `npm run check`, then
confirms `index.html` exists and that `vendor/three.*.min.js` match the files in the installed
`three` package. A newer run cancels the older one on pull requests only, so every push to a branch such as the dev branch or `main` finishes its check. The checkout does not persist credentials. The job times out at 10 minutes.

Supply chain: `.npmrc` pins the registry to `https://registry.npmjs.org/`, so `npm install` on a
machine with an internal registry configured cannot write private URLs into `package-lock.json`.
Before `npm ci`, CI fails if any `resolved` URL in the lockfile does not start with `https://registry.npmjs.org/`. The two GitHub Actions
are pinned to commit SHAs (checkout v4.3.1, setup-node v4.4.0). To update one, look up the new tag's
commit with `git ls-remote https://github.com/actions/<name> "refs/tags/<tag>"` and change the SHA
and the version comment together. Run `npm install <pkg>` only after checking `git diff package-lock.json`.

Not covered by CI: browser rendering, touch input, and the Pages deployment itself.

## Release and Pages

GitHub Pages publishes the root of `main` ("deploy from a branch"). There is no deploy workflow.
Confirm the setting under Settings > Pages in the repository. Merging to `main` is the release.
Work happens on branches cut from `hector/autonomous-development`; nothing here pushes to `main`.

## Rollback

1. Identify the offending commit or merge: `git log --oneline main`.
2. Revert it with a new commit. Use `git revert <sha>`, or `git revert -m 1 <sha>` for a merge commit.
   Never force-push `main`.
3. Run `npm ci && npm run check` on the revert branch and open a pull request. Agents prepare the
   revert and open the pull request only. Hector or Will merges it into `main`, per `docs/git-flow.md`.
   Reverting a merge commit means that branch cannot be merged again until someone reverts the revert.
4. After Pages redeploys (usually within a few minutes), open
   https://datadrivenangel.github.io/most_excellent_adventure/ in a private window, hard reload,
   and smoke test: walk, jump, grapple, take the helm, open Shipyard, press R.
5. Record the incident and the reverted sha in the status log.

If Pages shows a stale build, check the repository's Actions tab for the `pages-build-deployment`
run on `main` and re-run it.

## Benchmarks

`npm run bench` times `step()` from `src/sim.js` over 20,000 ticks in three scenarios (`idle`,
`walk`, `fly`) and prints mean, p50, p95, p99 and max milliseconds per tick as JSON.
Options: `--ticks N`, `--warmup N`, `--out FILE`.

`bench/baseline-win32-x64-node24.json` is one representative run recorded on dev tip `e92a022`
(Ryzen 5 PRO 230, Node 24.16, 189 tests). Compare only against reports from the same machine and
Node version. It is the run whose idle mean was closest to the median of the 12 below, so it
carries the same noise as any single run. Use the table, not the file, as the reference.

Run-to-run spread (12 runs of 20,000 ticks, same machine, mean ms per tick):

| Scenario | min | median | max | coefficient of variation |
|---|---|---|---|---|
| idle | 0.0103 | 0.0135 | 0.0537 | 68% |
| walk | 0.0110 | 0.0125 | 0.0310 | 38% |
| fly | 0.0069 | 0.0090 | 0.0192 | 41% |

The p99 per tick ranged 0.016 to 0.063 ms across runs. The same measurement on `267f6f6` (earlier
physics, 67 tests) gave medians of 0.0086, 0.0088 and 0.0048 ms and minimums of 0.0077, 0.0080 and
0.0043 ms. Medians rose 1.4x to 1.9x and minimums rose 34% to 60%. The minimums are the steadier
number, and they rose in all three scenarios, so a small real increase from the added physics is
likely. It is still tiny: the busiest scenario uses about 0.08% of a 60 Hz frame (16.67 ms).

A single run can be 2x the median or more (the idle maximum above is 4x), so one run cannot show a
regression. Use the median of at least 10 runs and the minimum as the reference, and call a change
real only when both move by more than the spread above. The `fly` scenario is the fastest because
piloting returns early.
The benchmark measures the headless sim only. Rendering cost
(draw calls, frame time in a browser) is not measured yet and needs a browser-based harness.

Run the benchmark before and after any change to `src/sim.js`, `src/contact.js` or the physics
backend (Phase 2). Compare medians of at least 10 runs, as described above, not single runs.

## Commit-address check (warn-only)

`.github/workflows/commit-authors.yml` runs `.github/scripts/check-commit-addresses.sh`
on pushes to `hector/autonomous-development` and `main`, and on pull requests. It
flags any new commit whose author or committer email is not in
`.github/allowed-emails.txt`.

- **Warn-only:** the workflow sets `ENFORCE: false`, so a bad address becomes a
  `::warning` annotation and the run still passes. It surfaces new leaks (for
  example an `@amazon` address) without blocking the owner's integration flow.
- **To enforce later:** set `ENFORCE: true` in a reviewed change and make the
  `authors` job a required status check on the protected branches. That is a
  repository-owner setting (the repo is the `DataDrivenAngel` account, Will's),
  and it should land only after the author-email source is fixed so honest
  pushes pass.
- **Baseline:** `BASELINE_SHA` floors the checked range at a fixed dev commit so
  pre-existing history this check cannot fix does not fail every run. It is
  `e92a022`; commits at or below it are not checked, on purpose (fixing them
  would need a force-push of published history, which the project does not do).
  Raise it only in a reviewed change that names the commits it newly exempts.
  - **Raise log** (non-allowed author/committer commits each raise newly exempts; addresses not recorded):
    - `1f65279` → `e92a022`: 20 of 53 newly-exempt commits carry a non-allowed address — `ec731f5 e1d6b12 86167b7 7696e53 e193f36 426d7f5 a294c56 3751dbf 8de7123 35b6c7c dcb8286 542b8b9 4800b7f 9b524dd 7b51870 657dbc0 7798cc4 5e8cebd 837a6f2 3d4ff2d`. Earlier raises exempted `a90b55e`, `f963043` and older.
- **Allowed list:** `.github/allowed-emails.txt` is a reviewed allowlist, never
  derived from history, read from the base commit so a change cannot approve its
  own addresses. Failures name only the commit and field, never the address.
- `will@datacommunitydc.org` is listed pending Will's confirmation that it is his
  address.

The report-only path-ownership check is deferred until `.github/ownership.json`
is reconciled with the current boundaries (the Stream A ownership regime is
superseded; see `docs/boundaries.md`).
