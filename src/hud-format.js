// Pure formatting for the helm HUD. No DOM and no three.js, so `node --test`
// covers it. game.js passes the live sim fields straight in: ship.yaw for the
// heading and ship.vel.y for the vertical speed. The precise world-north
// alignment of the heading is a cosmetic playtest detail; this maps yaw 0 to N
// and turns clockwise through E, S, W.

const POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

// Compass heading for a yaw in radians: { deg, label }. `deg` is a whole number
// in [0, 360) and `label` is the nearest 8-point name. yaw 0 -> 0 deg N,
// PI/2 -> 90 E, PI -> 180 S, 3*PI/2 -> 270 W. A non-finite yaw falls back to due N.
/**
 * @param {number} yawRad
 */
export function headingToCompass(yawRad) {
  const raw = Number.isFinite(yawRad) ? (yawRad * 180) / Math.PI : 0;
  const norm = ((raw % 360) + 360) % 360;
  return { deg: Math.round(norm) % 360, label: POINTS[Math.round(norm / 45) % 8] };
}

// Signed vertical speed, e.g. "+2.3 m/s" climbing, "-1.5 m/s" sinking, "0.0 m/s"
// level. A value within 0.05 m/s of zero (or non-finite) reads as level, so the
// sign does not flicker around the hover point.
/**
 * @param {number} vy
 */
export function formatVerticalSpeed(vy) {
  const v = Number.isFinite(vy) && Math.abs(vy) >= 0.05 ? vy : 0;
  const sign = v > 0 ? "+" : v < 0 ? "-" : "";
  return `${sign}${Math.abs(v).toFixed(1)} m/s`;
}
