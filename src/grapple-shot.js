// The grapple hook's flight from the hand to the anchor, for drawing only. The
// sim ties the rope at once (attach in sim.js); this module only says where the
// hook and the cord are drawn while it flies. Plain numbers and { x, y, z }
// points, no clock of its own: the caller passes the seconds since the shot
// began. Point functions write into arrays the caller owns, so a frame
// allocates nothing.

// Hook speed (m/s): a full 24 m shot lands in 0.15 s, quick enough to read as a shot.
export const HOOK_SPEED = 160;
// Shortest flight (s): three frames at 60 Hz, so a close shot is still seen.
export const MIN_FLIGHT = 0.05;
// Longest flight (s): a cap for any distance beyond the rope's reach.
export const MAX_FLIGHT = 0.2;
// Peak of the in-flight ripple as a fraction of the cord flown out so far.
const RIPPLE = 0.05;
// Scales t(1 - t)(1 - 2t), one wave along the cord, to a peak of 1.
const WAVE_PEAK = 6 * Math.sqrt(3);
// Midpoint drop of the settled rope per metre of slack.
const SLACK_SAG = 0.5;

export function flightTime(distance) {
  return Math.min(MAX_FLIGHT, Math.max(MIN_FLIGHT, distance / HOOK_SPEED));
}

// How far along its flight the hook is, 0 at the hand to 1 at the anchor. A
// zero, negative or non-finite input reads as landed, so the settled rope is
// drawn rather than something broken.
export function shotProgress(elapsed, distance) {
  if (!(distance > 0 && distance < Infinity && elapsed >= 0)) return 1;
  return Math.min(1, elapsed / flightTime(distance));
}

// The cord while the hook flies: from the hand to the hook, which is at
// progress along the straight line from the hand to the anchor. A small
// vertical ripple fades out as the hook lands. Returns out.
export function shotRope(hand, anchor, progress, out) {
  const n = out.length - 1;
  const dx = (anchor.x - hand.x) * progress;
  const dy = (anchor.y - hand.y) * progress;
  const dz = (anchor.z - hand.z) * progress;
  const ripple = RIPPLE * Math.sqrt(dx * dx + dy * dy + dz * dz) * (1 - progress) * WAVE_PEAK;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const p = out[k];
    p.x = hand.x + dx * t;
    p.y = hand.y + dy * t + ripple * t * (1 - t) * (1 - 2 * t);
    p.z = hand.z + dz * t;
  }
  return out;
}

// The rope once the hook has landed, from the anchor to the hand: straight when
// taut, sagging by half its slack at the middle. Returns out.
export function settledRope(anchor, hand, length, out) {
  const n = out.length - 1;
  const dx = hand.x - anchor.x;
  const dy = hand.y - anchor.y;
  const dz = hand.z - anchor.z;
  const sag = Math.max(0, length - Math.sqrt(dx * dx + dy * dy + dz * dz)) * SLACK_SAG;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const p = out[k];
    p.x = anchor.x + dx * t;
    p.y = anchor.y + dy * t - 4 * t * (1 - t) * sag;
    p.z = anchor.z + dz * t;
  }
  return out;
}
