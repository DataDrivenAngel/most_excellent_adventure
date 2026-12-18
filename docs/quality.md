# Code quality checks

Use Node 22.13+ on the 22.x line or Node 24. Run `npm ci` and `npm run check`.
Use `npm run fix` to apply Biome formatting, import organization and safe fixes.
Review the diff before committing.

## Complexity per function in src/**/*.js

| Measure | Warning starts at | New or increased score fails at |
| --- | ---: | ---: |
| ESLint cyclomatic | 16 | 31 |
| Biome cognitive | 31 | 41 |

The two scores are independent. A cyclomatic score falling from 45 to 35 passes.
After merge, 36 fails. A change from 20 to 25 warns. A new function at 31 fails.
Warnings remain visible for high scores even when they improve.

Run `npm run complexity` to compare the working tree with HEAD. To include
committed changes, set `QUALITY_BASE` to the target branch or commit.
CI uses the PR base or previous push. A new branch push uses the parent of
the tip. PR #8 and the first main push that introduces its aero module use
the reviewed PR #8 snapshot as its starting point.

The checker matches file path and lexical scope. Renames and moves can count
as new functions. Repeated anonymous callbacks in a scope match by order.
Use named functions for complex callbacks. Both revisions use the same tool
versions and rules. No baseline file needs updating.

## Request an exception

Keep order-sensitive physics together when extraction would obscure an invariant.
First consider whether a separate responsibility could move out safely.
Moderate warnings need no exception.

1. Copy the metric and fully qualified function key from `npm run complexity`.
2. Add one record per affected metric to `complexity-exceptions.json`. Set
   `max` to today's measured score. Describe the invariant, cite a real regression
   test and give a future UTC review date. This example is illustrative.

```json
[
  {
    "key": "cognitive src/contact.js.collide",
    "max": 47,
    "reason": "The contact pass must update velocity before resolving the next hit. Splitting the loop would hide that ordering.",
    "protectedBy": "test/contact.test.js",
    "reviewAfter": "2030-01-15"
  }
]
```

3. Run `npm run check`. CI checks the reference and runs the suite. The reviewer
   should verify that the test exercises the stated invariant and consider simpler
   organization. A nonempty test file alone cannot establish coverage.
4. An owner, member or collaborator other than the author must approve the
   latest PR commit. Re-run the failed **exception-review** job after approval.
   This read-only job checks GitHub reviews separately from the tests.
   Local checks and pushes validate proposals without granting review approval.

The base score remains the effective ceiling for unchanged records. If 47 falls
to 43, returning to 44 requires a revised request and approval. Delete the
record if the function disappears or returns to the normal limit. Removing
a record requires no special approval. Overdue reviews warn without blocking
unrelated changes. No exception is granted for an entire file or subsystem.

To enforce these checks at merge time, require both `check` and
`exception-review` in the target branch rules. Require current approvals
and dismiss stale reviews there as well. The CI job checks reviews at run time.

## Read the quality summary

Open the PR's **Check the demo** run summary or run `npm run complexity`.
The table compares the base and current source, counting each function once
at its highest severity. Peak scores cover flagged functions. Registered
exceptions include proposals awaiting review. The module count tracks
existing files named in the tsconfig include list. Use the changes to direct review.
There is no requirement to reduce the totals on every PR.

## Incremental type checking

`npm run typecheck` runs strict TypeScript checkJs without emitting files.
The shared threshold rules are checked on both branches. Aerodynamics and
the two HUD formatters join automatically when their files land with PR #8.
Add modules to the include list with JSDoc types as they become ready.
Keep existing modules covered. Type errors in the checked graph fail CI.
