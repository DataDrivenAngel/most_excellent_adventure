# Grapple targeting

## Why

When several grapple anchors sit near the crosshair, the old rule picked the one
whose direction best matched the camera and nothing else. Two rings at nearly the
same angle made the choice flip frame to frame, so the ready reticle and the
anchor you fire at jittered.

## What it must do

This section and the next describe the first, score-based design. The game now
uses the aim rule in "Rings and surfaces": no score bonus for the held target
and no hysteresis. `scoreCandidate` and `pickTarget` remain in
`src/targeting.js` with their tests but do not pick the game's target.

Pick one grapple target from the visible candidates with a single score, and hold
that choice steady when scores are close.

- **Camera alignment.** A candidate closer to where the camera points scores higher.
  This is the strongest term, so aiming still decides the target.
- **Input direction.** When the player pushes a movement direction, a candidate that
  lies that way scores a little higher. No input adds nothing.
- **Distance.** A nearer candidate scores higher. Anything past the rope reach
  (24 m) cannot be chosen.
- **Visibility.** A candidate off screen or out of sight is never chosen.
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
- Candidates: `src/grapple-candidates.js` measures each ring; `src/game.js` and the
  playground pass the records to the scoring module.
- Tests: `test/targeting.test.js` — `node --test`, fixed numeric inputs.

## Measurement and sight (audit, December 2026)

The scoring above was right, but the numbers fed to it were not.

- **Distance and input direction were measured in screen space.** The render loop
  called `world.project(camera)` on the ring position, which overwrites the
  vector with normalized device coordinates. Distance and input direction were
  then computed from that projected vector, so every ring sat about 4 m away
  wherever the ship was, and the 24 m reach never applied. Candidates are now
  built by `src/grapple-candidates.js` from a copy of the world point. Reach and
  input direction are measured from the chest, where the rope leaves the player
  and where `attach` measures it.
- **Rings behind solid things could be chosen.** A ring is now visible only when
  it is inside the camera frustum and nothing solid lies between the
  character's eyes and the ring. "Solid" means the island faces the ship
  collides with and the ship's own collider spheres (`contact.js`). The sight
  test ignores the last 0.4 m before the ring and any sphere that contains the
  eye or the ring. A custom ring sits inside its yard tip's sphere, so this keeps
  the ring's own mount from hiding it. From every grid point of the test decks,
  a ring is hidden only where the mast, a hull part or the raised deck is in the
  way (`test/grapple-los.test.js`). Sight starts at eye height (1.62 m), where
  the first-person camera sits; from the chest, the helm collider hid custom
  rings from the helm station.
- **A held target could go stale.** The game kept its selection after the target
  moved out of reach or sight, after its part was removed, replaced or broken,
  and after a custom hull lost its sail. The selection is now chosen afresh
  every frame (see "Rings and surfaces"), and `isTargetValid(state, target)`
  checks it again before F. A part target records the part `type` it was aimed
  at, so a different part in the same slot does not inherit it.
- **A hidden ring blocked the surface aim.** The game preferred a ring whenever
  the camera was aimed at one, even a ring out of sight or reach. Aiming at a
  ring behind the mast or an island then selected neither the ring nor the
  surface, and F fired at an earlier frame's pick.
- **A custom hull with no sail crashed the render loop.** `anchor()` added an
  undefined mount offset, which threw every frame while rings were listed, and
  inside `step()` while roped to a ring. `anchor()` now returns `null` for a ring
  with no mount, and that ring is never a candidate.

## Rings and surfaces

`chooseTarget({ candidates, surfaceHit })` in `src/targeting.js` decides what
the grapple button fires at this frame. `game.js` passes the ring candidates and
the first raycast hit under the reticle as `{ target, distance }`. In order:

1. A ring the camera is aimed at wins: visible, within `MAX_RANGE`, and within
   `AIM_CONE_DEGREES` (8 degrees) of the camera forward (`inAim`). Between
   several, the one nearest the aim wins; an exact tie goes to the movement
   direction, then to list order.
2. Otherwise the surface under the reticle wins when its distance is finite,
   zero or more and within `MAX_RANGE`. A hit that is not `{ fixed }` or
   `{ local }` with a finite point (own keys only) is no target.
3. Otherwise the result is `null`. A ring outside the cone is never picked, even
   when nothing else is in reach.

Nothing carries over from the last frame. The result is a plain-data copy: a
ring index, `{ fixed }` or `{ local, part?, type? }`.

What a press does with that target is decided by `grappleAction` in
`src/grapple-controls.js`: attach when free; while tethered, switch to a
different target or let go when there is none (or it is the same anchor).

## Simulation boundary

`grappleTarget(ship, target)` in `src/sim.js` decides whether a target names
something on this ship, and returns a plain-data copy or `null`:

- a ring: an integer from 0 to the last ring, with its sail mount present;
- `{ fixed: { x, y, z } }`: a finite world point;
- `{ local: { x, y, z }, part }`: a finite ship-local point on a part that is an
  own key of `ship.parts`;
- `{ local }` with no part: only on the starter hull.

`attach` uses it, refuses a target more than 24 m from the chest, and stores the
copy in `player.rope.index`, so the rope is plain serializable data. Each tick,
`step()` releases a rope whose target no longer resolves. Sight is a client rule
and is not checked by the simulation.

## Playground

The traversal playground (`playground.html?dev=playground`) now shows the game's
own numbers. `grappleTargetScores` in `src/diagnostics.js` runs the same
candidates, reach limit and aim cone as the game and returns, per ring,
`offAim` (degrees from the camera forward), `inCone`, `eligible` and `picked`.
The overlay lists one line per ring with its off-aim angle against the cone,
marks the pick, colours the picked marker green and larger, and greys out rings
that are out of sight or reach. Its pick goes through `chooseTarget` with no surface, so
F attaches to the ring on the "F ->" line, this frame's pick, and to nothing
when that line reads "nothing".

## Files and tests

- `src/grapple-candidates.js`: candidates, line of sight, target validity.
- `src/sim.js`: `anchor`, `grappleTarget`, `attach`, rope release in `step()`.
- `src/targeting.js`: `chooseTarget`, `inAim` and `AIM_CONE_DEGREES`;
  `scoreTerms` exposes the weighted terms behind `scoreCandidate`.
- `src/grapple-controls.js`: `grappleAction` (attach, switch, release, reel)
  and the Toggle/Hold mode (Toggle unless `localStorage` says Hold; no
  settings screen yet).
- `test/grapple-candidates.test.js`, `test/grapple-los.test.js`,
  `test/grapple-target.test.js`, `test/grapple-choose.test.js`,
  `test/diagnostics.test.js`, `test/grapple-controls.test.js`.

## Known limits

- Sight tests the collider spheres, not the rendered meshes, so a line can pass
  through the visible edge of a part or be blocked just outside it. The mast's
  collider has a radius of 0.29 m around its axis and the drawn mast a radius of
  at most 0.1 m, so from the far corners of a wide custom deck a ring is hidden
  by the collider while the drawn mast leaves it in view.
- Debris is not part of targeting. A falling box neither hides a ring nor stops
  the reticle (the reticle raycast tests the ship and the islands only), which
  fits the rule that debris never feeds back into the ship or the player.
- Only rings get a sight check. A surface aim comes from a ray cast against the
  rendered scene, so it is in sight by construction.
- `attach` still accepts any finite `{ fixed }` world point within reach. It does
  not check that the point lies on a surface. An authoritative server must
  resolve anchors itself.
