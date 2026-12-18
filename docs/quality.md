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
the tip. The initial milestone landing from the original main revision uses
the reviewed PR #8 snapshot as its starting point.

The checker matches file path and lexical scope. Renames and moves can count
as new functions. Repeated anonymous callbacks in a scope match by order.
Use named functions for complex callbacks. Both revisions use the same tool
versions and rules. No baseline file needs updating.

For physics or rendering, preserve tick order and test the behavior before
extracting helpers. Keep related decisions together. If an engine algorithm
truly needs a higher ceiling, propose a separate reviewed policy change with
a function-specific cap, rationale and regression test. There is no blanket
engine exemption.

## Incremental type checking

`npm run typecheck` runs strict TypeScript checkJs without emitting files.
Start with aerodynamics and the two HUD formatters listed in tsconfig.json.
Add modules to the include list with JSDoc types as they become ready.
Keep existing modules covered. Type errors in the checked graph fail CI.
