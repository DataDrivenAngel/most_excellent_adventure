// What the grapple and primary buttons do, decided without a browser. game.js
// maps right click, F and the touch Grapple button to "grapple" and left click
// to "primary", calls grappleAction on each press and release, and carries out
// the result. The mode is a client preference: it never enters sim state.

// A surface target this close to the current anchor counts as the same anchor,
// so pressing the grapple again while aiming where the rope already is lets go
// instead of re-anchoring a hair away.
export const SAME_ANCHOR_METRES = 1.5;

export const GRAPPLE_MODE_KEY = "skylark.settings.grapple";

// "hold" keeps the rope while the button is down; anything else is "toggle".
export function parseGrappleMode(value) {
  return value === "hold" ? "hold" : "toggle";
}

export function loadGrappleMode(storage) {
  try {
    return parseGrappleMode(storage?.getItem(GRAPPLE_MODE_KEY));
  } catch {
    return "toggle";
  }
}

export function saveGrappleMode(storage, mode) {
  try {
    storage?.setItem(GRAPPLE_MODE_KEY, parseGrappleMode(mode));
  } catch {
    // Storage blocked or full: the setting lasts for this session only.
  }
}

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// Whether two grapple targets name the same anchor. Rings compare by id;
// { fixed } points by world distance; { local } points on the same part (or both
// part-less) by distance in that frame.
function sameAnchor(a, b) {
  if (Number.isInteger(a) || Number.isInteger(b)) return a === b;
  if (!a || !b) return false;
  if (a.fixed && b.fixed) return gap(a.fixed, b.fixed) < SAME_ANCHOR_METRES;
  if (a.local && b.local && a.part === b.part) return gap(a.local, b.local) < SAME_ANCHOR_METRES;
  return false;
}

// One of: "attach", "switch", "release", "reel-in", "reel-stop", "primary",
// "none".
//   button    "grapple" or "primary"
//   phase     "down" or "up"
//   tethered  the player is on a rope
//   current   the rope's target (state.player.rope.index), or null
//   target    this frame's valid target (chooseTarget, checked), or null
//   mode      "toggle" or "hold" (anything else reads as "toggle")
// A grapple press attaches when free, and while tethered switches straight to a
// different target (chaining, on the ground or in the air) or lets go. In Hold
// the button's release also lets go. The primary button reels in while held on
// a rope; off the rope it is reserved for mining.
export function grappleAction({ button, phase, tethered, current, target, mode } = {}) {
  if (button === "primary") {
    if (phase === "up") return "reel-stop";
    if (phase === "down") return tethered ? "reel-in" : "primary";
    return "none";
  }
  if (button !== "grapple") return "none";
  if (phase === "up") return tethered && parseGrappleMode(mode) === "hold" ? "release" : "none";
  if (phase !== "down") return "none";
  const valid = target !== null && target !== undefined;
  if (!tethered) return valid ? "attach" : "none";
  return valid && !sameAnchor(target, current) ? "switch" : "release";
}

// Whether a click on a ring marker is a touch or pen tap, the only press that
// grapples the marker's ring. The click's own pointerType decides; a browser
// that leaves it empty falls back to the type of the last pointerdown on the
// marker. A click with detail 0 came from the keyboard, so it is never a tap.
export function markerTap(click) {
  if (!click || typeof click !== "object") return false;
  const { pointerType, detail, lastPointerType } = click;
  if (!Number.isFinite(detail) || detail < 1) return false;
  const type = typeof pointerType === "string" && pointerType ? pointerType : lastPointerType;
  return type === "touch" || type === "pen";
}
