# Git flow

Autonomous development happens on `hector/*` branches and never on `main`.

## Branches

- **`main`** is human-only. GitHub Pages publishes the repository root from `main`,
  so every commit there is live. Agents never push to `main` and never force-push
  it.
- **`hector/autonomous-development`** is the integration branch. Finished, reviewed
  feature work merges here first.
- **`hector/<topic>`** are feature branches, one per task, branched off the
  integration branch. Later rounds prefix the topic with the round number, so a
  branch reads `hector/round<n>-<topic>`. Examples from earlier rounds:
  `hector/collision-underside-fix`, `hector/grapple-targeting`,
  `hector/round6-sail-dock`, `hector/round10-docs`.

## Isolation and concurrency

- Each agent works in an independent clone and coordinates through remote feature branches. No two agents share a working directory or index.
- At most four code-writing agents run at once. Read-only research, architecture and review can run wider.
- Every stream creates `hector/<topic>` from the fetched remote integration tip. Nobody edits while checked out on `hector/autonomous-development`.
- See [Development boundaries](boundaries.md) for the clone recipe, concurrent ownership matrix and fetch-before-push sequence.

## Review and merge

- An independent reviewer, not the person who wrote the change, signs off each
  feature before it merges into `hector/autonomous-development`.
- Merging the integration branch into `main` is a separate, human decision. It
  goes through a pull request that Hector and Will review. Agents open the pull
  request; they do not merge it.

## Rules that never bend

- Never push to `main`.
- Never force-push any branch.
- Never touch another person's branches, including Will's.
- Stage the files you changed by name. Do not stage build output, logs, environment files or unrelated files; avoid `git add .` and `git add -A`.
- Fetch `origin/hector/autonomous-development` immediately before every authorized push.
- Push only your own feature branch, by name:

  ```
  git push origin hector/<topic>
  ```

- Keep `npm run check` green on the branch. CI runs it on every push and pull
  request.
