// Where each dock's lamp stands (the foot of its old mooring post), where a
// ship ties up at an island's shore, and the line from a moored hull to the
// island top nearest its berth, with the points the rope is drawn through. Pure
// and headless: plain numbers in and out, no scene objects, so a replay or a
// server could draw the same line.
//
// Not in this module (as debris.js lists its own): the rope's anchor and the
// lamp have no collider and neither the ship nor the player can hit them,
// there is no pier over open air, and nothing here adds sim state, a command
// or work in step. The rope keeps its drawn points above the ground but its
// end, which rests on it; between two points a straight segment can still dip
// a few centimetres into a ridge of the island top (see ropePoints).
import { docks, groundAt, islands, nearestDock } from "./terrain.js";

// How far (m) inside the island's rim a post's foot, a shore anchor and the
// rope's end lie, so they are on the top surface and not on the cliff lip.
const POST_INSET = 1;
// The nearest rim point is often a rim vertex, which sits on the seam between
// two ground wedges where groundAt's ray can miss both. Keep the point at least
// this fraction of a rim segment away from either end. This works around a
// terrain seam defect (groundOn misses on wedge seams inside the rim, too),
// which belongs to terrain.js.
const SEAM_MARGIN = 0.25;
// Height (m) of the old post's top above its foot. No post is drawn, but the
// sim still writes that point as a dock berth's anchor (see sim.js berthCheck),
// so it stays the same number.
const POST_HEIGHT = 2.2;
// Radius (m) of the post's foot, where the dock's lamp now rests.
export const POST_FOOT = 0.16;
// Height (m) of the rope's end above the ground: the anchor's shank radius, so
// the shank's ring end lies on the ground and not in it. anchorPose pitches the
// shank so its crown end does too.
export const ANCHOR_LIFT = 0.04;
// Length (m) of the anchor's shank, from the ring end at the rope's end to the
// crown.
export const ANCHOR_SHANK = 0.5;
// The rope is drawn as this many straight segments.
export const ROPE_SEGMENTS = 10;
// Height (m) the rope's centre line keeps above any ground under a drawn
// point: the cord is 0.03 m thick, so a sliver of air shows under it.
export const ROPE_CLEARANCE = 0.05;
// Midpoint drop of a free-hanging rope as a fraction of its length.
const SAG_PER_METRE = 0.06;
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
// postFoot. Works for any dock point { x, z, island }, real or not: null unless
// x and z are finite numbers and island indexes the island table.
export function postFor(dock) {
  const index = dock?.island;
  if (!Number.isInteger(index) || index < 0 || index >= islands.length) return null;
  if (!finite(dock.x, dock.z)) return null;
  const land = islands[index];
  const point = inland(land, nearestRim(rims[index], dock.x, dock.z));
  if (!point) return null;
  const y = postFoot(point.x, point.z);
  return y === null ? null : { ...point, y, height: POST_HEIGHT };
}

// Each island's tie point at its shore nearest (x, z), in table order: the rim
// point nearest (x, z), chosen and pulled inland as for a dock post, so a new
// island in the table gets a shore with no new code. `distance` is horizontal
// from (x, z) to that rim point (`edge`), `rise` is y minus the ground at the
// anchor. Which island is the shore is the mooring check's choice, by the
// hull's gap. An empty list for non-finite input; an island's entry is null
// where the ground misses. Every entry is null when (x, z) is inside any
// island's rim: a ship ties up beside an island, never over a top, not even to
// the shore of a neighbour across a channel. With `within`, an island whose
// whole rim is farther than that from (x, z) gets null without the rim search.
export function shoreAnchors(x, z, y, within = Number.POSITIVE_INFINITY) {
  if (!finite(x, z, y)) return [];
  if (overTop(x, z)) return islands.map(() => null);
  return islands.map((land, island) => {
    if (Math.hypot(x - land.x, z - land.z) - rimRadius[island] > within) return null;
    const rim = nearestRim(rims[island], x, z);
    const point = inland(land, rim);
    if (!point) return null;
    const edge = { x: rim.x, z: rim.z };
    return { island, ...point, distance: rim.d, rise: y - point.y, edge };
  });
}

// Each island's rim, the outline of its top, as the cliffs' top corners, and
// how far its farthest corner lies from the island's centre.
const rims = islands.map((land) => land.cliffs.map((faces) => faces[0][0]));
const rimRadius = rims.map((rim, i) =>
  Math.max(...rim.map((p) => Math.hypot(p.x - islands[i].x, p.z - islands[i].z))),
);

// Whether (x, z) is over an island's top: inside any island's rim.
export function overTop(x, z) {
  return rims.some((rim) => insideRim(rim, x, z));
}

// Whether (x, z) is inside a rim polygon, by counting the rim edges a ray
// toward +x crosses. Exact on the wedge seams, where groundAt can miss.
function insideRim(rim, x, z) {
  let inside = false;
  for (let i = 0, j = rim.length - 1; i < rim.length; j = i++) {
    const a = rim[i];
    const b = rim[j];
    if (a.z > z !== b.z > z && x < a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z)) inside = !inside;
  }
  return inside;
}

// The point of an island's rim (from rims) nearest (px, pz), kept SEAM_MARGIN
// off the segment ends, with its horizontal distance d.
function nearestRim(rim, px, pz) {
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
// Null when x or z is not a finite number or there is no ground at the centre.
export function postFoot(x, z, ground = groundAt) {
  if (!finite(x, z)) return null;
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

// The line from the moored hull to where it is tied, { dock, from, to, length },
// or null when not moored or when the state cannot give finite numbers. It ends
// ANCHOR_LIFT above the ground at the island top's point nearest the berth (see
// berthEnd). It starts at the tie point nearest that end, skipping any tucked
// under an island's top (a rope from there would climb through the rock)
// unless every one is; on a tie the first point in tiePoints order wins
// (cleats first, then Object.values order for placed parts).
export function mooringLine(state) {
  const ship = state?.ship;
  if (!ship?.moored || !ship.parts || typeof ship.parts !== "object" || !ship.pos) return null;
  if (!finite(ship.pos.x, ship.pos.y, ship.pos.z, ship.yaw, ship.bank)) return null;
  const end = berthEnd(ship.moored);
  if (!end) return null;
  const tie = nearestTie(ship, end.to);
  return tie && { dock: end.dock, from: tie.from, to: end.to, length: tie.length };
}

function nearestTie(ship, to) {
  let best = null;
  for (const local of tiePoints(ship.parts)) {
    const from = toWorld(ship, local.x, local.y, local.z);
    const length = Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z);
    const tucked = underTop(from);
    if (!best || (best.tucked && !tucked) || (best.tucked === tucked && length < best.length))
      best = { from, length, tucked };
  }
  return best && Number.isFinite(best.length) ? best : null;
}

// Whether a world point is below an island's top, horizontally inside it.
function underTop(p) {
  const ground = groundAt(p.x, p.z);
  return ground !== null && p.y < ground;
}

// Where the rope ends, { dock, to }: one rule for every berth, the island top's
// point nearest the berth (its rim point, pulled POST_INSET inland), ANCHOR_LIFT
// above the ground there. A shore berth stored that point as its anchor when
// it moored. A dock berth (or one saved before shores, with no kind, or of any
// other kind) finds it from the berth position on the island of the dock
// nearest the berth, which `dock` names. Null when the berth's numbers are not
// finite or the ground misses.
function berthEnd(moored) {
  const end = moored.kind === "shore" ? shoreEnd(moored.anchor) : dockEnd(moored);
  if (!end) return null;
  const ground = groundAt(end.x, end.z);
  if (ground === null) return null;
  return { dock: end.dock, to: { x: end.x, y: ground + ANCHOR_LIFT, z: end.z } };
}

function shoreEnd(a) {
  if (!a || typeof a !== "object" || !finite(a.x, a.y, a.z)) return null;
  return { dock: null, x: a.x, z: a.z };
}

function dockEnd(moored) {
  if (!finite(moored.x, moored.z)) return null;
  const dock = nearestDock(moored.x, moored.z);
  const island = dock?.island;
  if (!Number.isInteger(island) || island < 0 || island >= islands.length) return null;
  const point = inland(islands[island], nearestRim(rims[island], moored.x, moored.z));
  return point && { dock: docks.indexOf(dock), x: point.x, z: point.z };
}

// How the anchor at the rope's end lies, { yaw, pitch } in radians: its shank
// runs from line.to away from the hull, seen from above (yaw about +Y, 0 along
// +x), and is pitched (about its own horizontal cross axis, up positive) so its
// crown, too, is ANCHOR_LIFT above the ground there. The ground is read
// ANCHOR_SHANK out along the heading, which puts the crown exactly on a plane
// slope. Level where there is no ground under the crown.
export function anchorPose(line) {
  const { from, to } = line;
  const yaw = Math.atan2(from.z - to.z, to.x - from.x);
  const ground = groundAt(to.x + ANCHOR_SHANK * Math.cos(yaw), to.z - ANCHOR_SHANK * Math.sin(yaw));
  if (ground === null) return { yaw, pitch: 0 };
  return { yaw, pitch: Math.atan2(ground + ANCHOR_LIFT - to.y, ANCHOR_SHANK) };
}

export function ropeSag(length) {
  return length * SAG_PER_METRE;
}

// Point t in [0, 1] along a free-hanging rope from line.from to line.to (a
// parabola below the straight line), written into out.
export function ropePoint(line, t, out) {
  const { from, to } = line;
  out.x = from.x + (to.x - from.x) * t;
  out.y = from.y + (to.y - from.y) * t - 4 * t * (1 - t) * ropeSag(line.length);
  out.z = from.z + (to.z - from.z) * t;
  return out;
}

// The ROPE_SEGMENTS + 1 points the rope is drawn through, from line.from to
// line.to, written into out (made when not given). A function of the two ends
// and the island geometry only. A rope that clears the ground hangs free
// (ropePoint). Where the free rope would pass below the rim it last crosses
// (plus ROPE_CLEARANCE), it bends over that rim instead: two free-hanging
// spans, the bend a drawn point on the rim, ROPE_CLEARANCE above it. Then
// every inner point with ground under it is lifted to at least ROPE_CLEARANCE
// above that ground. The ends never move, and over open air the free sag
// stays. Between two points a segment is straight, so over a ridge of the top
// it can still dip below the ground by a few centimetres.
export function ropePoints(line, out = []) {
  const n = ROPE_SEGMENTS;
  for (let i = 0; i <= n; i++) out[i] ??= { x: 0, y: 0, z: 0 };
  hang(line, out, 0, n);
  const rim = lastRimCrossing(line.from, line.to);
  if (rim && dropAt(out, rim.t) < rim.y + ROPE_CLEARANCE) {
    const bend = { x: rim.x, y: rim.y + ROPE_CLEARANCE, z: rim.z };
    const first = span(line.from, bend);
    const second = span(bend, line.to);
    const split = Math.round((n * first.length) / (first.length + second.length));
    const k = Math.min(n - 1, Math.max(1, split));
    hang(first, out, 0, k);
    hang(second, out, k, n - k);
  }
  for (let i = 1; i < n; i++) {
    const p = out[i];
    const ground = groundAt(p.x, p.z);
    if (ground !== null && p.y < ground + ROPE_CLEARANCE) p.y = ground + ROPE_CLEARANCE;
  }
  return out;
}

function span(from, to) {
  return { from, to, length: Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) };
}

// A free-hanging rope's points 0..count, written into out from index start.
function hang(line, out, start, count) {
  for (let i = 0; i <= count; i++) ropePoint(line, i / count, out[start + i]);
}

// The height of the polyline out (evenly spaced in t) at t.
function dropAt(out, t) {
  const n = out.length - 1;
  const i = Math.min(n - 1, Math.floor(t * n));
  const f = t * n - i;
  return out[i].y + (out[i + 1].y - out[i].y) * f;
}

// Where the line from a to b, seen from above, last crosses an island's rim:
// { t, x, y, z } with t along the line and y the rim's height there (the top's
// outer edge runs straight between rim vertices), or null.
function lastRimCrossing(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  let best = null;
  for (const rim of rims) {
    for (let i = 0; i < rim.length; i++) {
      const p = rim[i];
      const q = rim[(i + 1) % rim.length];
      const ex = q.x - p.x;
      const ez = q.z - p.z;
      const denom = dx * ez - dz * ex;
      if (denom === 0) continue;
      const t = ((p.x - a.x) * ez - (p.z - a.z) * ex) / denom;
      const u = ((p.x - a.x) * dz - (p.z - a.z) * dx) / denom;
      if (t <= 0 || t >= 1 || u < 0 || u > 1 || (best && t <= best.t)) continue;
      best = { t, x: a.x + dx * t, y: p.y + (q.y - p.y) * u, z: a.z + dz * t };
    }
  }
  return best;
}
