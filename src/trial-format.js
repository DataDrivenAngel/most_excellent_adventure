// Trial-run readout formatting for the HUD. Pure, no DOM and no three.js, so
// `node --test` covers it. The sim always sets the elapsed trial time (s) and the
// docking speed (m/s), both 0 before the first trip; a non-finite value is left
// out of the readout rather than shown.
/**
 * @param {number} trialTime
 * @param {number} dockingSpeed
 */
export function formatTrial(trialTime, dockingSpeed) {
  const parts = [];
  if (Number.isFinite(trialTime)) parts.push(`trial ${trialTime.toFixed(1)} s`);
  if (Number.isFinite(dockingSpeed)) parts.push(`dock ${dockingSpeed.toFixed(1)} m/s`);
  return parts.join(" · ");
}
