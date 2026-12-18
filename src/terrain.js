import { Ray, Vector3 } from "../vendor/three.core.min.js";

const sectors = 32;
function island(x, y, z, r, phase) {
  const center = new Vector3(x, y, z);
  const rings = [];
  for (let j = 1; j <= 6; j++) {
    const t = j / 6;
    const ring = [];
    for (let i = 0; i < sectors; i++) {
      const a = (i * 2 * Math.PI) / sectors;
      const radius = r * t * (1 + 0.17 * Math.sin(3 * a + phase) + 0.09 * Math.cos(7 * a - phase));
      const dx = radius * Math.cos(a),
        dz = radius * Math.sin(a);
      const rise =
        phase === 0
          ? 0
          : r *
            (0.13 * Math.sin(dx * 0.32) * Math.cos(dz * 0.27) +
              0.09 * t * Math.sin(a + phase) -
              0.1 * t * t);
      ring.push(new Vector3(x + dx, y + rise, z + dz));
    }
    rings.push(ring);
  }
  const wedges = rings[0].map((_, i) => {
    const k = (i + 1) % sectors;
    const faces = [[center, rings[0][k], rings[0][i]]];
    for (let j = 1; j < rings.length; j++) {
      const inner = rings[j - 1],
        outer = rings[j];
      faces.push([inner[i], inner[k], outer[i]], [outer[i], inner[k], outer[k]]);
    }
    return faces;
  });
  // Both the renderer and the ship use this same closed set of cliff faces.
  const rim = rings.at(-1);
  const lip = rim.map((v) => new Vector3(v.x, v.y - 0.46, v.z));
  const base = rim.map(
    (v, i) =>
      new Vector3(
        x + (v.x - x) * 0.84,
        y - r * (0.55 + 0.12 * Math.sin(i * 26 + phase)),
        z + (v.z - z) * 0.84,
      ),
  );
  const tip = new Vector3(x, y - r * 1.24, z);
  const cliffs = rim.map((v, i) => {
    const k = (i + 1) % sectors;
    return [
      [v, rim[k], lip[k], lip[i]],
      [lip[i], lip[k], base[k], base[i]],
      [base[i], base[k], tip],
    ];
  });
  return { x, y, z, r, wedges, cliffs };
}

export const islands = [
  island(1, 0, 12, 3, 0),
  island(-6, -4, -53, 21, 1),
  island(43, -2, -22, 15, 2),
  island(30, 0, 26, 17, 3),
];

// Fixed mooring docks, each a world point off an island plus the
// radius a ship may moor within. The practice island (1, 0, 12) gets a dock to
// its east (-z, which the HUD compass reads as east), clear of the cliff faces so
// a moored hull sits in open air.
// shortcut: a point + radius, not a platform mesh. A dock has no pier.
// mooring-view.js draws a berth circle at the dock point (hidden while moored)
// and a mooring post with a lantern just inside the island's rim nearest it.
// Nothing stands on the dock point, and contact.js treats it as a contact
// sensor that never pushes the hull out. `island` is the index of the island
// the dock belongs to; dockLanding finds solid ground on it.
// The destination dock sits to the east (-z) of the (30, 0, 26) island, well beyond
// its rim (r 17) so a moored hull sits in open air clear of the cliffs - the
// target berth for a trial run from the practice island.
export const docks = [
  { x: 1, y: 0, z: 3, r: 4, island: 0 },
  { x: 30, y: 0, z: 6, r: 4, island: 3 },
];

// Room (m) a landing keeps from the island's rim in eight directions, so a
// player set down there stands well inside the walkable top. The practice
// island's top reaches only 3.5 m from its centre: 1.5 m still finds it a
// landing, 2 m does not.
const LANDING_CLEARANCE = 1.5;
// Spacing (m) of the search from a dock toward its island's centre.
const LANDING_STEP = 0.25;
// An island's top lies within this multiple of its radius from its centre.
const ISLAND_REACH = 1.3;

// Solid ground near a dock for setting a player down, as { x, y, z } with y the
// island top there, or null when the dock's island has no such spot. Searches
// the line from the dock to its island's centre and returns the first point
// with the island's top under it and LANDING_CLEARANCE of top all around.
export function dockLanding(dock) {
  const land = Number.isInteger(dock?.island) ? islands[dock.island] : undefined;
  if (!land || !Number.isFinite(dock.x) || !Number.isFinite(dock.z)) return null;
  const span = Math.hypot(land.x - dock.x, land.z - dock.z);
  if (!Number.isFinite(span)) return null;
  // Skip the steps before the island's reach, where no top can be, so a far
  // dock costs no more steps than a near one.
  const first = Math.max(0, Math.floor((span - land.r * ISLAND_REACH) / LANDING_STEP));
  const steps = Math.ceil((land.r * ISLAND_REACH) / LANDING_STEP) + 1;
  for (let n = 0; n <= steps && (first + n) * LANDING_STEP <= span; n++) {
    const t = span ? ((first + n) * LANDING_STEP) / span : 0;
    const x = dock.x + (land.x - dock.x) * t;
    const z = dock.z + (land.z - dock.z) * t;
    const y = groundOn(land, x, z);
    if (y !== null && clearOfRim(land, x, z)) return { x, y, z };
  }
  return null;
}

function clearOfRim(land, x, z) {
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const dx = LANDING_CLEARANCE * Math.cos(a);
    const dz = LANDING_CLEARANCE * Math.sin(a);
    if (groundOn(land, x + dx, z + dz) === null) return false;
  }
  return true;
}

// The dock nearest a world (x, z), or null when none are defined.
export function nearestDock(x, z) {
  let best = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const dock of docks) {
    const dist = Math.hypot(x - dock.x, z - dock.z);
    if (dist < bestDist) {
      bestDist = dist;
      best = dock;
    }
  }
  return best;
}

const down = new Ray(new Vector3(), new Vector3(0, -1, 0));
const up = new Ray(new Vector3(), new Vector3(0, 1, 0));
const hit = new Vector3();
export function ceilingAt(x, z) {
  let best = null;
  for (const land of islands) {
    if (Math.hypot(x - land.x, z - land.z) > land.r * 1.3) continue;
    up.origin.set(x, -200, z);
    for (const poly of land.cliffs.flat())
      for (let i = 2; i < poly.length; i++)
        if (
          up.intersectTriangle(poly[0], poly[i - 1], poly[i], false, hit) &&
          (best === null || hit.y < best)
        )
          best = hit.y;
  }
  return best;
}
// Top height of one island at (x, z), or null when its top is not there.
function groundOn(land, x, z) {
  const dx = x - land.x,
    dz = z - land.z;
  if (Math.hypot(dx, dz) > land.r * ISLAND_REACH) return null;
  const angle = Math.atan2(dz, dx);
  const sector = Math.floor((angle * sectors) / (2 * Math.PI) + sectors) % sectors;
  down.origin.set(x, 100, z);
  for (const [a, b, c] of land.wedges[sector]) {
    if (down.intersectTriangle(a, b, c, false, hit)) return hit.y;
  }
  return null;
}
export function groundAt(x, z) {
  for (const land of islands) {
    const y = groundOn(land, x, z);
    if (y !== null) return y;
  }
  return null;
}
