// Pure maths for the HUD: the charge gauges and the altitude-hold readout. No
// DOM, so `node --test` covers it. game.js passes the live sim fields straight
// in: ship.power/maxPower and ship.fuel/maxFuel for the gauges, and the ship for
// the hold text. The flight band comes from sim.js so the HUD and the sim agree.
import { ALTITUDE_CEILING, ALTITUDE_FLOOR } from "./sim.js";

// Charge fraction in [0, 1] for a store. An absent, zero, negative or non-finite
// max means "no store" and reads empty (0); a value over the max clamps to full.
export function gaugeFill(value, max) {
  const v = Number(value);
  const m = Number(max);
  if (!Number.isFinite(m) || m <= 0 || !Number.isFinite(v) || v <= 0) return 0;
  return Math.min(1, v / m);
}

// The altitude-hold readout: "off" with no valid target, "manual" while a lift
// command overrides the hold, otherwise the held height in whole metres. The
// height is clamped to the flight band, so it is always one the sim can hold.
export function formatHold({ altitudeTarget, altitudeManual }) {
  if (!Number.isFinite(altitudeTarget)) return "off";
  if (altitudeManual) return "manual";
  const held = Math.max(ALTITUDE_FLOOR, Math.min(ALTITUDE_CEILING, altitudeTarget));
  return `${Math.round(held)} m`;
}
