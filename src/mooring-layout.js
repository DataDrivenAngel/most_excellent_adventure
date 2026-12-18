// Where each dock's mooring post stands, where a ship ties up at an island's
// shore, and the line from a moored hull to its post or shore anchor. Pure and
// headless: plain numbers in and out, no scene objects, so a replay or a
// server could draw the same line.
//
// Not in this module (as debris.js lists its own): the post has no collider and
// neither the ship nor the player can hit it, there is no pier over open air,
// and nothing here adds sim state, a command or work in step. So the post is
// guaranteed to stand outside the berth circle, not outside every moored hull:
// a ship moored 1-4 m above dock height with its bow out over the island can
// enclose it (about 1-2 % of berth and heading combinations). The rope is a
// straight sagging line and can pass through the cliff when the ship moors
// below dock height, and into the ground at a shore, where it ties at ground
// level.
import { docks, groundAt, islands, nearestDock } from "./terrain.js";

// How far (m) inside the island's rim a post stands, so its foot is on the top
// surface and not on the cliff lip.
const POST_INSET = 1;
// The nearest rim point is often a rim vertex, which sits on the seam between
// two ground wedges where groundAt's ray can miss both. Keep the post at least
// this fraction of a rim segment away from either end. This works around a
// terrain seam defect (groundOn misses on wedge seams inside the rim, too),
// which belongs to terrain.js.
const SEAM_MARGIN = 0.25;
// Post height (m) from its foot; the line ties off at the top.
export const POST_HEIGHT = 2.2;
// Radius (m) of the post's foot.
export const POST_FOOT = 0.16;
// The foot sits on the lowest ground round its edge, so no gap shows on the
// downhill side (at dock 1 the edge falls up to 0.068 m below the centre).
// FOOT_SAMPLES points on the edge, plus the centre, are read; between samples
// the ground can fall a little lower (under 0.006 m at 32 samples, for posts
// every 5 degrees round all four islands), which FOOT_MARGIN covers.
const FOOT_SAMPLES = 32;
const FOOT_MARGIN = 0.01;
// Ship-local tie points on the starter hull: bow, stern and three pairs along
// the deck edge, from the rib table in ship.js.
export const STARTER_CLEATS = [
  { x: 5.2, y: 0.3, z: 0 },
  { x: 3, y: 0, z: 1.55 },
  { x: 3, y: 0, z: -1.55 },
  { x: 0, y: 0, z: 1.7 },
  { x: 0, y: 0, z: -1.7 },
  { x: -3, y: 0, z: 1.6 },
  { x: -3, y: 0, z: -1.6 },
  { x: -4.8, y: 0.25, z: 0 },
];

const finite = (...values) => values.every(Number.isFinite);

export function dockPost(index) {
  if (!Number.isInteger(index) || index < 0 || index >= docks.length) return null;
  return postFor(docks[index]);
}

// The point of the dock island's rim nearest the dock (kept SEAM_MARGIN off the
// segment ends), pulled POST_INSET toward the island centre, its foot set by
// postFoot. Works for any dock point { x, z, island }, real or not.
export function postFor(dock) {
  const land = islands[dock?.island];
  if (!land) return null;
  const point = inland(land, nearestRim(land, dock.x, dock.z));
  if (!point) return null;
  const y = postFoot(point.x, point.z);
  return y === null ? null : { ...point, y, height: POST_HEIGHT };
}

// The tie point at the shore nearest (x, z): the rim point of the island whose
// rim is nearest, chosen and pulled inland as for a dock post, so a new island
// in the table gets a shore with no new code. `distance` is horizontal from
// (x, z) to that rim point (`edge`), `rise` is y minus the ground at the anchor.
// Null for non-finite input or when no island has ground there.
export function shoreAnchor(x, z, y) {
  let best = null;
  for (const shore of shoreAnchors(x, z, y))
    if (shore && (!best || shore.distance < best.distance)) best = shore;
  return best;
}

// shoreAnchor for each island in table order (null where the ground misses), or
// an empty list for non-finite input.
export function shoreAnchors(x, z, y) {
  if (!finite(x, z, y)) return [];
  return islands.map((land, island) => {
    const rim = nearestRim(land, x, z);
    const point = inland(land, rim);
    if (!point) return null;
    const edge = { x: rim.x, z: rim.z };
    return { island, ...point, distance: rim.d, rise: y - point.y, edge };
  });
}

// The point of an island's rim nearest (px, pz), kept SEAM_MARGIN off the
// segment ends, with its horizontal distance d.
function nearestRim(land, px, pz) {
  const rim = land.cliffs.map((faces) => faces[0][0]);
  let best = null;
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i];
    const b = rim[(i + 1) % rim.length];
    const point = closestOnSegment(px, pz, a.x, a.z, b.x, b.z);
    const d = Math.hypot(point.x - px, point.z - pz);
    if (!best || d < best.d) best = { ...point, d };
  }
  return best;
}

// A rim point pulled POST_INSET toward the island centre, on the ground there,
// as { x, y, z }, or null when the ground misses.
function inland(land, rim) {
  const inward = Math.hypot(land.x - rim.x, land.z - rim.z);
  const x = rim.x + ((land.x - rim.x) / inward) * POST_INSET;
  const z = rim.z + ((land.z - rim.z) / inward) * POST_INSET;
  const y = groundAt(x, z);
  return y === null ? null : { x, y, z };
}

// The height of a post's foot centred at (x, z), from `ground` (groundAt, or a
// stand-in for tests): FOOT_MARGIN below the lowest ground at the centre and
// round the edge, so never above the centre's ground. Edge points with no
// ground (off the rim, on a seam) are skipped; with none, the centre decides.
// Null when there is no ground at the centre.
export function postFoot(x, z, ground = groundAt) {
  const centre = ground(x, z);
  if (!Number.isFinite(centre)) return null;
  let lowest = centre;
  for (let k = 0; k < FOOT_SAMPLES; k++) {
    const a = (k * 2 * Math.PI) / FOOT_SAMPLES;
    const edge = ground(x + POST_FOOT * Math.cos(a), z + POST_FOOT * Math.sin(a));
    if (Number.isFinite(edge)) lowest = Math.min(lowest, edge);
  }
  return lowest - FOOT_MARGIN;
}

function closestOnSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const along = ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz);
  const t = Math.max(SEAM_MARGIN, Math.min(1 - SEAM_MARGIN, along));
  return { x: ax + t * dx, z: az + t * dz };
}

// Ship-local point to world, with the sim's deck pose: roll (bank) about the
// bow axis, then yaw about Y, then the ship position.
function toWorld(ship, x, y, z) {
  const cb = Math.cos(ship.bank);
  const sb = Math.sin(ship.bank);
  const cy = Math.cos(ship.yaw);
  const sy = Math.sin(ship.yaw);
  const ry = y * cb - z * sb;
  const rz = y * sb + z * cb;
  return {
    x: x * cy + rz * sy + ship.pos.x,
    y: ry + ship.pos.y,
    z: -x * sy + rz * cy + ship.pos.z,
  };
}

// Tie points in ship-local metres: every placed part with a finite position,
// and on the starter hull its cleats too, so a piece on the far rail or the
// upper level never takes the rope from the near rail.
function tiePoints(parts) {
  const placed = [];
  for (const p of Object.values(parts)) {
    if (p && finite(p.x, p.z, p.y ?? 0)) placed.push({ x: p.x, y: p.y ?? 0, z: p.z });
  }
  return parts.hull?.type === "hull" ? [...STARTER_CLEATS, ...placed] : placed;
}

// The line from the moored hull to where it is tied, or null when not moored
// or when the state cannot give finite numbers. At a shore it ends at the
// berth's stored anchor and names no dock. At a dock (or a berth saved before
// shores, which has no kind) it ends at the top of the post of the dock nearest
// the berth, recomputed so the rope always meets the drawn post. The line
// starts at the tie point nearest that end; on a tie the first point in
// tiePoints order wins (cleats first, then Object.values order for placed
// parts).
export function mooringLine(state) {
  const ship = state?.ship;
  if (!ship?.moored || !ship.parts || typeof ship.parts !== "object" || !ship.pos) return null;
  if (!finite(ship.pos.x, ship.pos.y, ship.pos.z, ship.yaw, ship.bank)) return null;
  const end = berthEnd(ship.moored);
  if (!end) return null;
  const { to } = end;
  let best = null;
  for (const local of tiePoints(ship.parts)) {
    const from = toWorld(ship, local.x, local.y, local.z);
    const length = Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z);
    if (!best || length < best.length) best = { from, length };
  }
  if (!best || !Number.isFinite(best.length)) return null;
  return { dock: end.dock, from: best.from, to, length: best.length };
}

function berthEnd(moored) {
  if (moored.kind === "shore") {
    const a = moored.anchor;
    if (!a || typeof a !== "object" || !finite(a.x, a.y, a.z)) return null;
    return { dock: null, to: { x: a.x, y: a.y, z: a.z } };
  }
  if (!finite(moored.x, moored.z)) return null;
  const dock = nearestDock(moored.x, moored.z);
  if (!dock) return null;
  const index = docks.indexOf(dock);
  const post = dockPost(index);
  if (!post) return null;
  return { dock: index, to: { x: post.x, y: post.y + post.height, z: post.z } };
}
