// Read-only diagnostics for the dev playground. No renderer or browser input here.
// It reads the shared island geometry to report the surface under the player
// (height, normal, contact point) without touching the owned collision code.

import { Ray, Vector3 } from "../vendor/three.core.min.js";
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

// HOOK for the grapple-targeting builder. Returns scored grapple candidates so the
// overlay can rank them (camera align, input direction, distance, visibility,
// hysteresis). Empty until that builder lands; the overlay renders whatever it gets.
// Expected shape: [{ anchor: Vector3, score: number, label: string }].
export function grappleTargetScores(_state, _camera) {
  return [];
}
