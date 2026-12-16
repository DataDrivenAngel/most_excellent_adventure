# Git flow

Autonomous development happens on `hector/*` branches and never on `main`.

## Branches

- **`main`** is human-only. GitHub Pages publishes the repository root from `main`,
  so every commit there is live. Agents never push to `main` and never force-push
  it.
- **`hector/autonomous-development`** is the integration branch. Finished, reviewed
  feature work merges here first.
- **`hector/<topic>`** are feature branches, one per task, branched off the
  integration branch. Examples: `hector/traversal-playground`,
  `hector/collision-underside-fix`, `hector/grapple-targeting`,
  `hector/steering-docs`.

## Worktrees and concurrency

- At most four code-writing agents run at once. Each owns its own branch and its
  own worktree, so no two writers share a working tree. Read-only research,
  architecture and review can run wider.
- Create a feature worktree from the integration branch:

  ```
  git worktree add -b hector/<topic> <path> hector/autonomous-development
  ```

- Work and commit in that worktree only. Stage the files you changed by name;
  do not stage build output or unrelated files.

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
- Push only your own feature branch, by name:

  ```
  git push origin hector/<topic>
  ```

- Keep `npm run check` green on the branch. CI runs it on every push and pull
  request.
