// Founder and recovery tuning, in one place so the numbers are easy to change.
// sim.js decides both: a ship whose root part (`hull`) reaches 0 health
// founders and falls out of the sky, then is recovered at its last dock.

// Downward acceleration (m/s²) of a foundered ship's altitude, Earth gravity as
// lift.js loadWeight uses, and the fall speed (m/s) it cannot pass.
export const FOUNDER_GRAVITY = 9.81;
export const FOUNDER_TERMINAL = 20;
// Seconds after foundering that the ship is recovered, if it has not reached
// the altitude floor first.
export const FOUNDER_DELAY = 6;
// Seconds the HUD shows that the ship was recovered.
export const RECOVERED_SHOW = 3;

// HUD text for a foundered or just-recovered ship, or null. Reads only the
// plain fields ship.foundered and ship.recoveredAt.
export function founderLabel(ship, time) {
  if (ship.foundered) return "Hull lost · sinking";
  if (Number.isFinite(ship.recoveredAt) && time - ship.recoveredAt < RECOVERED_SHOW)
    return "Recovered at the dock · ship repaired";
  return null;
}
