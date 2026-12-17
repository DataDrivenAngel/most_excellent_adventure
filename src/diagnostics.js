// Read-only diagnostics for the dev playground. No renderer or browser input here.
// It reads the shared island geometry to report the surface under the player
// (height, normal, contact point) without touching the owned collision code.

import { Ray, Vector3 } from "../vendor/three.core.min.js";
import { grappleCandidates } from "./grapple-candidates.js";
import { chooseTarget, STICKY, scoreCandidate, scoreTerms } from "./targeting.js";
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

// Grapple ring scores for the playground overlay. They come from the same
// candidates, scoring and hysteresis the game uses, so the readout shows exactly
// what F would pick. `input` is the world-space movement input and `held` the
// ring held last frame, which gets the STICKY bonus. A ring with no mount (a
// custom hull without its sail) is left out. Each entry is the candidate record
// from grapple-candidates.js plus:
//   anchor   the ring's world position (Vector3)
//   score    the sum of the terms plus the sticky bonus; pickTarget compares
//            this for an eligible ring
//   label    "ring <id>"
//   terms    { align, input, distance }, each already weighted
//   sticky   the hysteresis bonus applied (0 or STICKY)
//   eligible visible and within rope reach, so pickTarget may choose it
//   picked   the ring F fires at this frame (chooseTarget; the playground has no
//            surface aim)
// Eligible entries come first, each group by descending score. Ties keep ring
// order, as pickTarget does, so the pick (when there is one) is always first.
export function grappleTargetScores(state, camera, { input, held = null } = {}) {
  const candidates = grappleCandidates(state, camera, input);
  const pick = chooseTarget({ candidates, held });
  const entries = candidates
    .filter((c) => c.point)
    .map((c) => {
      const terms = scoreTerms(c);
      const eligible = scoreCandidate(c) !== Number.NEGATIVE_INFINITY;
      const sticky = eligible && c.id === held ? STICKY : 0;
      return {
        ...c,
        anchor: new Vector3(c.point.x, c.point.y, c.point.z),
        score: terms.align + terms.input + terms.distance + sticky,
        label: `ring ${c.id}`,
        terms,
        sticky,
        eligible,
        picked: c.id === pick,
      };
    });
  return entries.sort((a, b) => b.eligible - a.eligible || b.score - a.score);
}
