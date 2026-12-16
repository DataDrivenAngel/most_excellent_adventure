// Trial-run readout formatting for the HUD. Pure, no DOM and no three.js, so
// `node --test` covers it. The elapsed trial time (s) and the docking speed (m/s)
// arrive from the sailing-trial sim slice; read them defensively, so the readout
// is blank until that slice sets them and fills in as each value appears.
export function formatTrial(trialTime, dockingSpeed) {
  const parts = [];
  if (Number.isFinite(trialTime)) parts.push(`trial ${trialTime.toFixed(1)} s`);
  if (Number.isFinite(dockingSpeed)) parts.push(`dock ${dockingSpeed.toFixed(1)} m/s`);
  return parts.join(" · ");
}
