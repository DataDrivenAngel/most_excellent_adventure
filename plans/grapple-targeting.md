# Grapple targeting

## Why

When several grapple anchors sit near the crosshair, the old rule picked the one
whose direction best matched the camera and nothing else. Two rings at nearly the
same angle made the choice flip frame to frame, so the ready reticle and the
anchor you fire at jittered.

## What it must do

Pick one grapple target from the visible candidates with a single score, and hold
that choice steady when scores are close.

- **Camera alignment.** A candidate closer to where the camera points scores higher.
  This is the strongest term, so aiming still decides the target.
- **Input direction.** When the player pushes a movement direction, a candidate that
  lies that way scores a little higher. No input adds nothing.
- **Distance.** A nearer candidate scores higher. Anything past the rope reach
  (24 m) cannot be chosen.
- **Visibility.** An off-screen candidate is never chosen.
- **Hysteresis.** The target already held keeps a small score bonus, so a rival that
  is only marginally better does not steal it. A rival that is clearly better does.

## Measurable behaviour

1. Each term moves the score in the stated direction, holding the others fixed.
2. With the held target and a rival within the hysteresis margin, the held target stays.
3. With a rival beyond the margin, the rival wins.
4. Equal scores resolve to the same candidate every time (first in the list).
5. No visible candidate in reach yields no target.

## Where

- Scoring: `src/targeting.js` — pure functions, no browser, no three.js.
- Wiring: `src/game.js` render loop builds candidate descriptors and calls the module.
- Tests: `test/targeting.test.js` — `node --test`, fixed numeric inputs.
