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

// A ring is a grapple target only while the camera points within this many
// degrees of it. Wide enough to hit a ring mid-swing, narrow enough that a ring
// off to the side is never grabbed. Tune by feel.
export const AIM_CONE_DEGREES = 8;

// A ring dead centre can measure an alignment a rounding step above 1.
const ALIGN_SLACK = 1e-9;

// Whether one ring candidate may be grappled: visible, in reach and inside the
// aim cone. A distance below zero or an alignment outside [-1, 1] is not a
// measurement, so it is not aimed at.
export function inAim(c, opts = {}) {
  const cone = Math.cos(((opts.aimConeDegrees ?? AIM_CONE_DEGREES) * Math.PI) / 180);
  const { distance, align } = c;
  if (!Number.isFinite(distance) || distance < 0 || distance > (opts.maxRange ?? MAX_RANGE))
    return false;
  if (!Number.isFinite(align) || align > 1 + ALIGN_SLACK || align < cone) return false;
  return c.visible === true;
}

// A plain copy of a finite { x, y, z }, or null.
function point(v) {
  if (!v || typeof v !== "object") return null;
  const { x, y, z } = v;
  return [x, y, z].every(Number.isFinite) ? { x, y, z } : null;
}

// A fresh plain copy of a surface target, { fixed } or { local, part?, type? },
// or null for any other shape.
function plainSurface(target) {
  if (!target || typeof target !== "object") return null;
  if (Object.hasOwn(target, "fixed")) {
    const fixed = point(target.fixed);
    return fixed && { fixed };
  }
  if (!Object.hasOwn(target, "local")) return null;
  const local = point(target.local);
  if (!local) return null;
  const copy = { local };
  for (const key of ["part", "type"]) {
    if (target[key] === undefined) continue;
    if (typeof target[key] !== "string") return null;
    copy[key] = target[key];
  }
  return copy;
}

// The grapple target this frame, as plain data, or null.
//   candidates  this frame's ring candidates (grapple-candidates.js)
//   surfaceHit  the surface under the reticle as { target, distance }, where
//               target is { fixed } or { local, part?, type? }; or null
// The ring nearest the aim inside the cone wins; on an exact tie the movement
// input decides, then list order. Without one, the surface in reach; else null.
// Nothing carries over from earlier frames.
export function chooseTarget({ candidates = [], surfaceHit = null } = {}, opts = {}) {
  let best = null;
  for (const c of candidates) {
    if (!inAim(c, opts)) continue;
    const better =
      best === null ||
      c.align > best.align ||
      (c.align === best.align && (c.inputDir ?? 0) > (best.inputDir ?? 0));
    if (better) best = c;
  }
  if (best) return best.id;
  const maxRange = opts.maxRange ?? MAX_RANGE;
  const distance = surfaceHit?.distance;
  if (!Number.isFinite(distance) || distance < 0 || distance > maxRange) return null;
  return plainSurface(surfaceHit.target);
}
