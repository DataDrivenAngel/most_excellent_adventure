// Pure maths for the HUD gauges and the altitude-trim control. No DOM and no
// three.js, so `node --test` covers it. game.js reads the live energy fields
// (ship.power/maxPower, ship.fuel/maxFuel) and the pilot's altitude target and
// passes them straight in.

// The altitude band the trim control may seek, in metres above sea level.
// shortcut: a fixed band; make it depend on lift capacity once that is wired.
export const ALT_MIN = 0;
export const ALT_MAX = 120;

// Charge fraction in [0, 1] for a store. An absent, zero, negative or non-finite
// max means "no store" and reads empty (0); a value over the max clamps to full.
export function gaugeFill(value, max) {
  const v = Number(value);
  const m = Number(max);
  if (!Number.isFinite(m) || m <= 0 || !Number.isFinite(v) || v <= 0) return 0;
  return Math.min(1, v / m);
}

// Hold the altitude target inside the flight band; a non-finite target rests at
// the floor so a bad read cannot send the autopilot chasing NaN.
export function clampAltitude(target) {
  const t = Number.isFinite(target) ? target : ALT_MIN;
  return Math.min(ALT_MAX, Math.max(ALT_MIN, t));
}

// A whole-metre, clamped label for the altitude-target readout, e.g. "48 m".
export function formatAltitudeTarget(target) {
  return `${Math.round(clampAltitude(target))} m`;
}
