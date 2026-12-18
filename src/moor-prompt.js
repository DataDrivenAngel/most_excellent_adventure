// The one-line mooring prompt and the touch button label, from the mooring
// check. Pure: no DOM, no three.js, so node tests cover every row.

// How far from a dock (in dock radii) the prompt explains a refused moor.
const NEAR_RADII = 3;

const why = {
  fast: () => "Too fast to moor",
  height: (check) => (check.rise > 0 ? "Too high to moor" : "Too low to moor"),
  far: () => "Closer to moor",
};

export function mooringPrompt({ piloting, ship }, check, touch) {
  if (!piloting) return null;
  // Until the keys from the approach are let go, throttle does not cast off.
  if (check.reason === "moored" && ship?.castOffArmed !== true)
    return touch ? "Let go, then throttle up to cast off" : "G · Cast off";
  if (check.reason === "moored")
    return touch ? "Throttle up to cast off" : "G · Cast off (or throttle up)";
  if (check.ok) return touch ? "Moor" : "G · Moor";
  if (!why[check.reason] || !(check.distance <= NEAR_RADII * check.radius)) return null;
  return why[check.reason](check);
}

export function mooringButton({ piloting }, check) {
  if (!piloting) return null;
  if (check.reason === "moored") return "Cast off";
  return check.ok ? "Moor" : null;
}
