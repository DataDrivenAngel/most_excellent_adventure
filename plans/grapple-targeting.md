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
  and after a custom hull lost its sail. `isTargetValid(state, target)` now runs
  every frame and before F; a stale selection is dropped. A part target records
  the part `type` it was aimed at, so a different part in the same slot does not
  inherit it.
- **A custom hull with no sail crashed the render loop.** `anchor()` added an
  undefined mount offset, which threw every frame while rings were listed, and
  inside `step()` while roped to a ring. `anchor()` now returns `null` for a ring
  with no mount, and that ring is never a candidate.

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
candidates, score, reach limit and hysteresis as the game and returns each term
(alignment, input, distance). The overlay lists one line per ring, marks the
pick, colours the picked marker green and larger, and greys out rings that are
out of sight or reach. F attaches to the shown pick only while it is valid.

## Files and tests

- `src/grapple-candidates.js`: candidates, line of sight, target validity.
- `src/sim.js`: `anchor`, `grappleTarget`, `attach`, rope release in `step()`.
- `src/targeting.js`: `scoreTerms` exposes the weighted terms behind
  `scoreCandidate`.
- `test/grapple-candidates.test.js`, `test/grapple-los.test.js`,
  `test/grapple-target.test.js`, `test/diagnostics.test.js`.

## Known limits

- Sight tests the collider spheres, not the rendered meshes, so a line can pass
  through the visible edge of a part or be blocked just outside it.
- Only rings get a sight check. A surface aim comes from a ray cast against the
  rendered scene, so it is in sight by construction.
- `attach` still accepts any finite `{ fixed }` world point within reach. It does
  not check that the point lies on a surface. An authoritative server must
  resolve anchors itself.
