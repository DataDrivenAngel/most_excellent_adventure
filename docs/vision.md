# Vision

Most Excellent Adventure is an original, physics-driven skyship game that runs in a
web browser. You pilot and walk a flying ship across a world of floating islands.

## What we are building

A multiplayer, open-world skyship adventure. The ship is built from parts, flown
with real physics, and sailed between islands. Players walk its deck while it moves,
swing from a grapple rope, and land on moving surfaces.

## Who it is for

Players who enjoy traversal and building. The first feeling we chase is movement:
the world should be fun to move through before any other goal exists.

## Why it matters

Movement and traversal are the flagship feel. If moving, swinging, and landing are
satisfying on their own, every later feature rests on a strong base. The work is
original. Research informs it, but no outside game's code or assets are copied.

## What done looks like

The full game is a multi-year roadmap (`plans/20261214.md`, milestones 0 to 14).
This is not a single release. Progress ships in small, playable steps, and each
milestone has its own acceptance test in the roadmap.

The near-term slice proves the base:

- A development-only playground to test traversal and physics in isolation.
- Deterministic physics that a human can still judge by playing it.
- A grapple that targets surfaces well, backed by tests.
- The known island-underside collision bug fixed, with a regression test.

Code passing its checks is necessary but not sufficient. A feature is done when it
is tested, reported honestly, and judged fun by a human playtest, not when it
merely compiles.
