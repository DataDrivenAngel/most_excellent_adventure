# Branch playtests

Bookmark [the lobby](https://datadrivenangel.github.io/most_excellent_adventure/branches/).
Push a branch to this repository and wait for **Check the demo** and **Publish Skylark and branch previews**.
Open the branch from the lobby and check the short commit ID. You can bookmark its Play link across pushes.
No PR is needed. Forks are excluded.

Each run rebuilds the site from current branch tips. The game at the root comes from main.
Only commits with a successful push run of check.yml qualify. A failing or pending branch loses its
play link on rebuild. If main has no passing check, the last site stays live. Deleting a branch
drops its preview on the next successful deployment. Keep the push check on development branches.
New static asset directories must be added to the file list in scripts/pages.mjs.

## Enable once after merging

1. Wait for the main push check to pass. In Settings → Pages, change Source from **Deploy from a branch** to **GitHub Actions**.
2. In Actions, run **Publish Skylark and branch previews** manually on main to seed existing branches.
3. Check the root game, then open a branch from the lobby and press B to open the shipyard.

All previews are public and share the production origin, including browser storage.
Only give push access to trusted developers. The publisher reads static files and never runs branch scripts on the runner.
Players run that branch's JavaScript in their browser.

To roll back, disable the publishing workflow and restore **Deploy from a branch** with main and / (root).
Verify the root game after the Pages build completes.

## Play from a pull request

Open **View deployment** for **Skylark PR 8** (for example, on PR #8) to launch that branch directly.
After Pages publishes, the workflow matches each open PR to the exact branch and commit in the
published site. It also runs after PR checks so opening a PR later works without another push.
The link follows the branch as it changes. Historical deployments do not preserve old builds.
