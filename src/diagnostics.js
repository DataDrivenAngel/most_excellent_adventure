// Read-only diagnostics for the dev playground. No renderer or browser input here.
// It reads the shared island geometry to report the surface under the player
// (height, normal, contact point) without touching the owned collision code.

import { Ray, Vector3 } from "../vendor/three.core.min.js";
import { grappleCandidates } from "./grapple-candidates.js";
import { AIM_CONE_DEGREES, chooseTarget, inAim } from "./targeting.js";
import { islands } from "./terrain.js";

const sectors = 32;
const probe = new Ray(new Vector3(), new Vector3(0, -1, 0));
const point = new Vector3();
const edge1 = new Vector3();
const edge2 = new Vector3();

// The ground directly under (x, z): its height, the triangle it hit, the surface
// normal there and the contact point. Mirrors terrain.js groundAt but also returns
// the normal and point the overlay draws. Returns null when nothing is below.
export function groundInfo(x, z) {
  for (const land of islands) {
    if (Math.hypot(x - land.x, z - land.z) > land.r * 1.3) continue;
    const angle = Math.atan2(z - land.z, x - land.x);
    const sector = Math.floor((angle * sectors) / (2 * Math.PI) + sectors) % sectors;
    probe.origin.set(x, 100, z);
    for (const [a, b, c] of land.wedges[sector]) {
      if (!probe.intersectTriangle(a, b, c, false, point)) continue;
      edge1.subVectors(b, a);
      edge2.subVectors(c, a);
      const normal = edge1.cross(edge2).normalize();
      if (normal.y < 0) normal.negate();
      return { y: point.y, point: point.clone(), normal, island: land };
    }
  }
  return null;
}

// Grapple ring readout for the playground overlay. It comes from the same
// candidates and aim rule (chooseTarget) the game uses, so it shows exactly what
// the grapple button would take. `input` is the world-space movement input. A
// ring with no mount (a custom hull without its sail) is left out. Each entry is
// the candidate record from grapple-candidates.js plus:
//   anchor   the ring's world position (Vector3)
//   label    "ring <id>"
//   offAim   degrees between the camera forward and the ring
//   inCone   offAim is within AIM_CONE_DEGREES
//   eligible visible, in rope reach and in the cone
//   picked   the ring chooseTarget takes this frame (the playground has no
//            surface aim)
// Eligible entries come first, each group nearest the aim first. The pick is the
// first eligible entry, except on an exact tie in aim, where chooseTarget lets
// the movement input decide and this order keeps the candidate list order.
export function grappleTargetScores(state, camera, { input } = {}) {
  const candidates = grappleCandidates(state, camera, input);
  const pick = chooseTarget({ candidates });
  const entries = candidates
    .filter((c) => c.point)
    .map((c) => {
      const offAim = (Math.acos(Math.min(1, Math.max(-1, c.align))) * 180) / Math.PI;
      return {
        ...c,
        anchor: new Vector3(c.point.x, c.point.y, c.point.z),
        label: `ring ${c.id}`,
        offAim,
        inCone: offAim <= AIM_CONE_DEGREES + 1e-9,
        eligible: inAim(c),
        picked: c.id === pick,
      };
    });
  return entries.sort((a, b) => b.eligible - a.eligible || a.offAim - b.offAim);
}
