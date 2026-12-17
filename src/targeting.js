// Grapple target scoring. Pure functions, no browser, no three.js, no wall clock,
// so the whole thing runs under `node --test`. The caller (game.js) measures the
// geometry each frame and hands this module plain numbers.
//
// A candidate describes one aimable anchor:
//   id       any stable key (a ring index, say); compared with ===
//   align    cos of the angle between the camera forward and the direction to the
//            candidate, in [-1, 1]; 1 is dead ahead
//   inputDir cos of the angle between the movement input and the direction to the
//            candidate, in [-1, 1]; 0 when the player is not pushing a direction
//   distance metres from the player to the candidate (>= 0)
//   visible  false drops the candidate from contention

export const MAX_RANGE = 24;

// Camera aim dominates; input nudges; distance breaks otherwise-even aim.
export const WEIGHTS = { align: 1, input: 0.25, distance: 0.35 };

// The held target carries this bonus, so a rival must beat it by more than the
// margin to take over. Big enough to stop near-equal flicker, small enough that a
// clearly better aim still wins.
export const STICKY = 0.05;

// The weighted terms a candidate's score adds up, before the visibility and
// range gate. The playground shows them as the score breakdown.
export function scoreTerms(c, weights = WEIGHTS, maxRange = MAX_RANGE) {
  const align = (c.align + 1) / 2; // [-1,1] -> [0,1]
  const input = Math.max(0, c.inputDir); // only a matching push helps
  const near = 1 - c.distance / maxRange; // [0,1] in reach, nearer is higher
  return {
    align: weights.align * align,
    input: weights.input * input,
    distance: weights.distance * near,
  };
}

// A single candidate's score, or -Infinity when it cannot be chosen at all.
export function scoreCandidate(c, weights = WEIGHTS, maxRange = MAX_RANGE) {
  if (!c.visible || !(c.distance <= maxRange)) return Number.NEGATIVE_INFINITY;
  const terms = scoreTerms(c, weights, maxRange);
  return terms.align + terms.input + terms.distance;
}

// Choose one candidate id, or null when none is in reach and visible.
// `currentId` is the target held last frame; it gets the hysteresis bonus.
// On an exact tie the earlier candidate in the list wins, so the choice is stable.
export function pickTarget(candidates, currentId = null, opts = {}) {
  const weights = opts.weights ?? WEIGHTS;
  const maxRange = opts.maxRange ?? MAX_RANGE;
  const sticky = opts.sticky ?? STICKY;
  let bestId = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const c of candidates) {
    const base = scoreCandidate(c, weights, maxRange);
    if (base === Number.NEGATIVE_INFINITY) continue;
    const score = c.id === currentId ? base + sticky : base;
    if (score > bestScore) {
      bestScore = score;
      bestId = c.id;
    }
  }
  return bestId;
}

// The camera counts as aimed at a ring when the ring lies within about 4.4
// degrees of its forward direction (cos >= RING_AIM). An aimed ring beats the
// surface under the reticle.
export const RING_AIM = 0.997;

const point = (v) => ({ x: v.x, y: v.y, z: v.z });

// A fresh plain copy of a surface target: { fixed } or { local, part?, type? }.
function plainSurface(target) {
  if (target.fixed) return { fixed: point(target.fixed) };
  const copy = { local: point(target.local) };
  if (target.part !== undefined) copy.part = target.part;
  if (target.type !== undefined) copy.type = target.type;
  return copy;
}

// The grapple target F fires at this frame, as plain data, or null.
//   candidates  this frame's ring candidates; only visible, in-reach ones count
//   held        last frame's result; a ring id keeps its hysteresis bonus
//   surfaceHit  the surface under the reticle as { target, distance }, where
//               target is { fixed } or { local, part?, type? }; or null
// A ring aimed at wins, then the surface in reach, then the best-scoring ring.
// Nothing carries over from earlier frames except the hysteresis bonus.
export function chooseTarget({ candidates = [], held = null, surfaceHit = null } = {}, opts = {}) {
  const weights = opts.weights ?? WEIGHTS;
  const maxRange = opts.maxRange ?? MAX_RANGE;
  const ring = pickTarget(candidates, held, opts);
  const aimed = candidates.some(
    (c) => c.align >= RING_AIM && scoreCandidate(c, weights, maxRange) > Number.NEGATIVE_INFINITY,
  );
  if (ring !== null && aimed) return ring;
  if (surfaceHit?.target && surfaceHit.distance <= maxRange) return plainSurface(surfaceHit.target);
  return ring;
}
