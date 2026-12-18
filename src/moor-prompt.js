// The one-line mooring prompt and the touch button label, from the mooring
// check and the dock table. Pure: no DOM, so node tests cover every row.
import { docks } from "./terrain.js";

// How far from a dock (in dock radii) the prompt explains a refused moor.
const NEAR_RADII = 3;

// S and the touch stick pulled down are both full reverse thrust at the helm.
const why = {
  fast: (_check, touch) => `Too fast to moor · ${touch ? "pull back to brake" : "S brakes"}`,
  height: (check) => (check.rise > 0 ? "Too high to moor" : "Too low to moor"),
  far: () => "Closer to moor",
};

// True while the ship is still leaving the dock it cast off from: the dock
// contact episode that mooring opened (see dockStrike in sim.js) stays open
// until the ship has been clear of that berth and dock for 30 ticks. Hints for
// that dock, and for the shore beside it, would only nag the pilot then. A ship
// closing on the dock again gets them back; at rest it is not closing.
function leaving(ship, check) {
  const episode = ship?.dockContact;
  if (episode?.berthed !== true) return false;
  if (check.kind !== "shore" && check.dock !== episode.dock) return false;
  const dock = docks[episode.dock];
  if (!dock || !ship.pos || !ship.vel) return true;
  const closing = ship.vel.x * (dock.x - ship.pos.x) + ship.vel.z * (dock.z - ship.pos.z);
  return !(closing > 0);
}

export function mooringPrompt({ piloting, ship }, check, touch) {
  if (!piloting) return null;
  // Until the keys from the approach are let go, throttle does not cast off.
  if (check.reason === "moored" && ship?.castOffArmed !== true)
    return touch ? "Let go, then throttle up to cast off" : "G · Cast off";
  if (check.reason === "moored")
    return touch ? "Throttle up to cast off" : "G · Cast off (or throttle up)";
  if (check.ok && check.kind === "shore")
    return touch ? "Moor at the shore" : "G · Moor at the shore";
  if (check.ok) return touch ? "Moor" : "G · Moor";
  if (!why[check.reason] || !(check.distance <= NEAR_RADII * check.radius)) return null;
  if (leaving(ship, check)) return null;
  return why[check.reason](check, touch);
}

export function mooringButton({ piloting }, check) {
  if (!piloting) return null;
  if (check.reason === "moored") return "Cast off";
  return check.ok ? "Moor" : null;
}
