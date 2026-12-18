# Engineering principles

Keep it simple. Write high-quality code, and only as much as the change needs.

- Work in small, playable steps. Follow [the roadmap](plans/20261214.md) and prove shipbuilding, physics and sailing before expanding the world.
- Use clear names and focused functions. Reuse existing code before adding dependencies or abstractions.
- **Linting** — Run the formatter and linter. Fix warnings at the source.
- **Tests** — Test changed behavior. Add a regression test for each bug fix. Use repeatable inputs for physics and networking tests.
- **CI/CD** — Automate linting, tests and production builds on pull requests and pushes. Deploy only artifacts that passed those checks.
- **DevOps** — Keep setup reproducible, secrets out of source control and rollback steps documented. Check service health after deployment.
- **Make sure it works.** Run the relevant checks and play through the changed flow. For multiplayer, use two clients. Report what passed and anything you could not verify.

## Complexity and maintainability

- Choose the simplest implementation that expresses the game mechanic. Give each function one clear job.
- When touching a complex function, look for a small simplification within the feature. Keep unrelated cleanup separate.
- Preserve tick order, determinism and performance. Test behavior before extracting a helper. Give it a meaningful responsibility instead of splitting code just to lower a score.
- Moderate warnings need no paperwork. For unavoidable high increases, follow [the exception process](docs/quality.md#request-an-exception). Explain the tradeoff, reference a regression test and get independent approval.
- Review the quality summary for regressions. Improvements can accumulate over a milestone.

This is the way.

## Writing style

ISO 24495-1 for internal docs.
