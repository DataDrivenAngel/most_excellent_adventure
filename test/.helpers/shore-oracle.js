import { buildColliders } from "../../src/contact.js";
import { docks, groundAt, islands } from "../../src/terrain.js";

// The documented mooring rule, rebuilt from the island and dock tables with
// this file's own geometry (see docs/physics-and-testing.md, shore mooring),
// so it does not share code with the check it judges. It sits in a dot folder
// because `node --test` with no arguments skips dot-named paths.
//
// Inside a dock's berth (horizontally, inclusive) the dock decides. Otherwise,
// with the origin over no island's top, the shore is the island whose rim point
// lies nearest the hull's collider spheres; it is in reach when that gap is at
// most SHORE_REACH, and its rise is the ship's height minus the ground 1 m
// inland of the rim point. With neither, the reason is "far". Rise and speed
// limits are inclusive and the same for both kinds.

export const MAX_RISE = 4;
export const MAX_SPEED = 3;
export const SHORE_REACH = 6;
const INLAND = 1;
// m: two gaps this close cannot be told apart from rounding.
export const GAP_MARGIN = 1e-6;
// Points read on each rim segment when bounding a shore.
const SAMPLES = 64;

const rims = islands.map((land) => land.cliffs.map((faces) => faces[0][0]));
const segments = rims.map((rim) => rim.map((a, k) => [a, rim[(k + 1) % rim.length]]));

function foot(x, z, [a, b]) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
  return { x: a.x + t * dx, z: a.z + t * dz };
}

const far = (p, x, z) => Math.hypot(p.x - x, p.z - z);
const rimDistance = (i, x, z) => Math.min(...segments[i].map((seg) => far(foot(x, z, seg), x, z)));

// Inside the rim polygon by a crossing count toward +x.
function overTop(i, x, z) {
  let inside = false;
  const rim = rims[i];
  for (let k = 0, j = rim.length - 1; k < rim.length; j = k++) {
    const a = rim[k];
    const b = rim[j];
    if (a.z > z !== b.z > z && x < a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z)) inside = !inside;
  }
  return inside;
}

// The hull's collider spheres seen from above, for a ship at heading 0 and
// level, which is how every pose here is built.
export function hullCircles(ship) {
  return buildColliders(ship).map((c) => ({
    x: ship.pos.x + c.local.x,
    z: ship.pos.z + c.local.z,
    r: c.r,
  }));
}

export const gapTo = (circles, x, z) => Math.min(...circles.map((c) => far(c, x, z) - c.r));

// The ground 1 m inland of a rim point of island i, toward its centre.
export function groundInland(i, p) {
  const land = islands[i];
  const inward = Math.hypot(land.x - p.x, land.z - p.z);
  return groundAt(
    p.x + ((land.x - p.x) / inward) * INLAND,
    p.z + ((land.z - p.z) / inward) * INLAND,
  );
}

// The shore's rim point is the one nearest the origin, kept off the seams: it
// may slide along its segment toward the segment's middle, never past it. So
// bound the gap and the rise over every point between each segment's nearest
// point and its middle that can be that close. Null when no ground is read.
function bounds(i, circles, { x, y, z }) {
  const keep = segments[i].map((seg) => {
    const [a, b] = seg;
    return { near: foot(x, z, seg), mid: { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 } };
  });
  const nearest = Math.min(...keep.map((k) => far(k.near, x, z)));
  const within =
    Math.max(
      ...keep.filter((k) => far(k.near, x, z) <= nearest + 1e-9).map((k) => far(k.mid, x, z)),
    ) + 1e-9;
  const out = { gmin: Infinity, gmax: -Infinity, rmin: Infinity, rmax: -Infinity, ground: 0 };
  for (const { near, mid } of keep) {
    if (far(near, x, z) > within) continue;
    for (let j = 0; j <= SAMPLES; j++) {
      const p = {
        x: near.x + ((mid.x - near.x) * j) / SAMPLES,
        z: near.z + ((mid.z - near.z) * j) / SAMPLES,
      };
      if (far(p, x, z) > within) continue;
      const gap = gapTo(circles, p.x, p.z);
      out.gmin = Math.min(out.gmin, gap);
      out.gmax = Math.max(out.gmax, gap);
      const ground = groundInland(i, p);
      if (ground === null) continue;
      out.ground++;
      out.rmin = Math.min(out.rmin, y - ground);
      out.rmax = Math.max(out.rmax, y - ground);
    }
  }
  return out.ground ? out : null;
}

function limits(rise, speed) {
  if (Math.abs(rise) > MAX_RISE) return "height";
  return speed > MAX_SPEED ? "fast" : "ok";
}

// The shore answer from bounds: the rise decides only when every possible
// anchor gives the same side of the limit.
function shoreAnswer(found, speed) {
  if (found.gmax > SHORE_REACH - GAP_MARGIN) return { skip: "reach" };
  if (found.rmin > MAX_RISE || found.rmax < -MAX_RISE) return { reason: "height", kind: "shore" };
  if (found.rmax <= MAX_RISE && found.rmin >= -MAX_RISE) {
    return { reason: limits(0, speed), kind: "shore" };
  }
  return { skip: "rise" };
}

// { reason, kind } as the documented rule gives them for the ship's pose, or
// { skip } where this oracle cannot decide: "reach" or "rise" (a possible
// anchor on each side of the limit), "shores" (two islands may be nearest),
// "rim" (the origin on a rim line) or "ground" (no ground read).
export function expected(ship) {
  const { x, y, z } = ship.pos;
  const speed = ship.vel.length();
  const dock = [...docks].sort((a, b) => far(a, x, z) - far(b, x, z))[0];
  if (far(dock, x, z) <= dock.r) return { reason: limits(y - dock.y, speed), kind: "dock" };
  const far_ = { reason: "far", kind: null };
  if (rims.some((_, i) => rimDistance(i, x, z) < GAP_MARGIN)) return { skip: "rim" };
  if (rims.some((_, i) => overTop(i, x, z))) return far_;
  const circles = hullCircles(ship);
  const reach = rims
    .map((_, i) => i)
    .filter(
      (i) =>
        Math.min(...circles.map((c) => rimDistance(i, c.x, c.z) - c.r)) <= SHORE_REACH + GAP_MARGIN,
    );
  const found = reach.map((i) => bounds(i, circles, ship.pos));
  if (found.includes(null)) return { skip: "ground" };
  const near = found
    .filter((f) => f.gmin <= SHORE_REACH + GAP_MARGIN)
    .sort((a, b) => a.gmin - b.gmin);
  if (near.length === 0) return far_;
  if (near.length > 1 && near[1].gmin <= near[0].gmax) return { skip: "shores" };
  return shoreAnswer(near[0], speed);
}

// Points to set poses off: each rim segment's middle, its outward normal and
// the ground 1 m inland of it, for every `every`th segment of each island. A
// pose there is near the limits it is set at, but a hull longer than a small
// island, or nearer a neighbour, may tie up elsewhere, so `expected` still
// judges it.
export function shorePoints(every) {
  const out = [];
  for (const [i, segs] of segments.entries()) {
    const land = islands[i];
    for (let k = 0; k < segs.length; k += every) {
      const [a, b] = segs[k];
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      let n = { x: (b.z - a.z) / len, z: -(b.x - a.x) / len };
      if (n.x * (mid.x - land.x) + n.z * (mid.z - land.z) < 0) n = { x: -n.x, z: -n.z };
      out.push({ island: i, segment: k, mid, normal: n, ground: groundInland(i, mid) });
    }
  }
  return out;
}
