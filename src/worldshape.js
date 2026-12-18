// Deterministic shape and ground queries for generated islands, as plain data.
// Every number comes from integer hashing, + - * /, Math.floor, Math.min,
// Math.max, Math.round, comparisons and literals, so every JavaScript engine
// builds the same vertices bit for bit. Trigonometry is a literal table. See
// plans/world-generation.md, section 11.

import {
  DECK_HIGH,
  DECK_LOW,
  hash32,
  MAX_RADIUS,
  MIN_RADIUS,
  PHASE_STEP,
  WORLD_LIMIT,
} from "./worldgen.js";

// Sectors around an island, as in island() in terrain.js; also the table size.
export const SECTORS = 32;
// Top rings from the centre out to the rim, as in island().
export const RINGS = 6;
// sin(n * PI / 16) for n = 0 to 8: the exact closed forms (nested square roots
// of 2) evaluated to 60 digits, then rounded to the nearest double and written
// with up to 17 significant digits. The n = 4 entry is the language's own
// Math.SQRT1_2, which is that same nearest double.
const QUARTER = [
  0,
  0.19509032201612828,
  0.3826834323650898,
  0.5555702330196022,
  Math.SQRT1_2,
  0.8314696123025452,
  0.9238795325112867,
  0.9807852804032304,
  1,
];
// sin(n * PI / 16) for n = 0 to 31, filled by exact symmetry from QUARTER.
export const SINE = Object.freeze(
  Array.from({ length: SECTORS }, (_, n) => {
    const k = n % 16;
    const value = QUARTER[k <= 8 ? k : 16 - k];
    return n < 16 ? value : 0 - value; // 0 - value keeps sin(PI) at +0, not -0
  }),
);
const sine = (n) => SINE[n & (SECTORS - 1)];
const cosine = (n) => SINE[(n + 8) & (SECTORS - 1)];
// Outline lobes, as in island(): 3 lobes of 0.17 and 7 lobes of 0.09.
const LOBE3 = 0.17;
const LOBE7 = 0.09;
// Relief, as fractions of r. RELIEF is a hashed one- and two-lobe swell that
// replaces island()'s sin(0.32 dx) cos(0.27 dz) term (0.13 there; 0.125 keeps
// the top strictly inside the generator's band and its slopes walkable). TILT
// is the one-lobe lean and DOME the fall towards the rim, both as in island().
const RELIEF = 0.125;
const TILT = 0.09;
const DOME = 0.1;
// Cliffs, as in island(): the lip drops LIP_DROP m below the rim, the base sits
// at BASE_INSET of the rim's offset and BASE_DEPTH +- BASE_SPREAD of r below
// the centre, and the tip TIP_DEPTH of r below the centre.
const LIP_DROP = 0.46;
const BASE_INSET = 0.84;
const BASE_DEPTH = 0.55;
const BASE_SPREAD = 0.12;
const TIP_DEPTH = 1.24;
// Positions are snapped to 1/64 m to key the shape hash.
const KEY_SCALE = 64;
const UINT32 = 4294967296;
// Hash draw indices for the shape.
const DRAW_MIX = 0;
const DRAW_LOBE1 = 1;
const DRAW_LOBE2 = 2;
const DRAW_BASE = 3;
// Ground queries skip points beyond REACH * r from the centre, as groundAt in
// terrain.js does; it clears the 1.26 outline bound and its rounding.
const REACH = 1.3;

const finite = (v) => typeof v === "number" && Number.isFinite(v);

// The phase step count 1 to 31 of a valid descriptor, or 0.
function phaseSteps(phase) {
  if (!finite(phase)) return 0;
  const steps = Math.round(phase / PHASE_STEP);
  return steps >= 1 && steps < SECTORS && PHASE_STEP * steps === phase ? steps : 0;
}

// Runs read on an outside object, or gives null for a non-object or when a
// getter or a Proxy throws. Each read destructures the fields it needs once,
// so a getter cannot change a value between the check and the use.
function readOnce(object, read) {
  if (typeof object !== "object" || object === null) return null;
  try {
    return read(object);
  } catch {
    return null;
  }
}

// The fields of a valid descriptor, with its phase as a step count, or null.
function readDescriptor(descriptor) {
  return readOnce(descriptor, ({ id, x, y, z, r, phase }) => {
    if (typeof id !== "string") return null;
    if (!finite(x) || x < -WORLD_LIMIT || x >= WORLD_LIMIT) return null;
    if (!finite(z) || z < -WORLD_LIMIT || z >= WORLD_LIMIT) return null;
    if (!finite(y) || y < DECK_LOW || y > DECK_HIGH) return null;
    if (!finite(r) || r < MIN_RADIUS || r > MAX_RADIUS) return null;
    const m = phaseSteps(phase);
    return m > 0 ? { id, x, y, z, r, m } : null;
  });
}

// The body of a generated island as plain data, or null for a malformed
// descriptor. The top centre is (x, y, z); rings[j][i] is the top vertex of
// ring j (0 innermost, RINGS - 1 the rim) on sector ray i; lip[i] and base[i]
// are the cliff vertices under rim vertex i; tip is the lowest point. Every
// point is an [x, y, z] array.
export function islandShape(descriptor) {
  const fields = readDescriptor(descriptor);
  if (fields === null) return null;
  const { id, x, y, z, r, m } = fields;
  const key = hash32(Math.floor(x * KEY_SCALE) >>> 0, Math.floor(z * KEY_SCALE) >>> 0, m, 0);
  const draw = (a, b, index) => hash32(key, a, b, index) / UINT32;
  const mix = draw(0, 0, DRAW_MIX);
  const lobe1 = Math.floor(draw(0, 0, DRAW_LOBE1) * SECTORS);
  const lobe2 = Math.floor(draw(0, 0, DRAW_LOBE2) * SECTORS);
  const rings = [];
  for (let j = 1; j <= RINGS; j++) {
    const t = j / RINGS;
    const ring = [];
    for (let i = 0; i < SECTORS; i++) {
      const radius = r * t * (1 + LOBE3 * sine(3 * i + m) + LOBE7 * cosine(7 * i - m));
      const swell = mix * sine(i + lobe1) + (1 - mix) * sine(2 * i + lobe2);
      const rise = r * (RELIEF * t * swell + TILT * t * sine(i + m) - DOME * t * t);
      ring.push([x + radius * cosine(i), y + rise, z + radius * sine(i)]);
    }
    rings.push(ring);
  }
  const rim = rings[RINGS - 1];
  const lip = rim.map(([px, py, pz]) => [px, py - LIP_DROP, pz]);
  const base = rim.map(([px, , pz], i) => {
    const depth = BASE_DEPTH + BASE_SPREAD * (2 * draw(i, 0, DRAW_BASE) - 1);
    return [x + (px - x) * BASE_INSET, y - r * depth, z + (pz - z) * BASE_INSET];
  });
  return { id, x, y, z, r, rings, lip, base, tip: [x, y - r * TIP_DEPTH, z] };
}

// The top triangles of sector i, wound counter-clockwise seen from above.
function topFaces(shape, i) {
  const k = (i + 1) % SECTORS;
  const { rings } = shape;
  const centre = [shape.x, shape.y, shape.z];
  const faces = [[centre, rings[0][k], rings[0][i]]];
  for (let j = 1; j < RINGS; j++) {
    const inner = rings[j - 1];
    const outer = rings[j];
    faces.push([inner[i], inner[k], outer[i]], [outer[i], inner[k], outer[k]]);
  }
  return faces;
}

// The underside triangles of sector i (lip to base, base to tip).
function undersideFaces(shape, i) {
  const k = (i + 1) % SECTORS;
  const { lip, base, tip } = shape;
  return [
    [lip[i], lip[k], base[k]],
    [lip[i], base[k], base[i]],
    [base[i], base[k], tip],
  ];
}

// Every face of the closed body as triangles, wound so the normal points out:
// per sector the top, the rim-to-lip wall, then the underside. The points are
// fresh copies of the shape's, shared between the faces of one call. A
// malformed shape gives [].
export function shapeTriangles(shape) {
  const body = readShape(shape);
  if (body === null) return [];
  const { lip } = body;
  const rim = body.rings[RINGS - 1];
  const faces = [];
  for (let i = 0; i < SECTORS; i++) {
    const k = (i + 1) % SECTORS;
    faces.push(
      ...topFaces(body, i),
      [rim[i], rim[k], lip[k]],
      [rim[i], lip[k], lip[i]],
      ...undersideFaces(body, i),
    );
  }
  return faces;
}

// Twice the signed x-z area of (a, b, p), evaluated with the edge's ends in a
// fixed order. The two triangles that share an edge then get exactly opposite
// values, so rounding can never put a point outside both of them.
function edge(a, b, p) {
  const swap = a[0] > b[0] || (a[0] === b[0] && a[2] > b[2]);
  const [lo, hi] = swap ? [b, a] : [a, b];
  const value = (hi[0] - lo[0]) * (p[2] - lo[2]) - (hi[2] - lo[2]) * (p[0] - lo[0]);
  return swap ? -value : value;
}

// The height of the triangle at p, or null when p is outside it. Inclusive:
// a point on an edge or a vertex counts as inside.
function heightIn([a, b, c], p) {
  const turn = edge(a, b, c) < 0 ? -1 : 1;
  const wa = turn * edge(b, c, p);
  const wb = turn * edge(c, a, p);
  const wc = turn * edge(a, b, p);
  // Written as !(w >= 0) so that a NaN weight from an overflow is outside.
  if (!(wa >= 0 && wb >= 0 && wc >= 0)) return null;
  const sum = wa + wb + wc;
  if (sum === 0) return null;
  const height = (wa * a[1] + wb * b[1] + wc * c[1]) / sum;
  return Number.isFinite(height) ? height : null;
}

// A fresh [x, y, z] of finite numbers, or null.
function readPoint(point) {
  if (!Array.isArray(point) || point.length !== 3) return null;
  const x = point[0];
  const y = point[1];
  const z = point[2];
  return finite(x) && finite(y) && finite(z) ? [x, y, z] : null;
}

// Fresh copies of exactly `count` points, or null.
function readPoints(list, count) {
  if (!Array.isArray(list) || list.length !== count) return null;
  const points = [];
  for (let i = 0; i < count; i++) {
    const point = readPoint(list[i]);
    if (point === null) return null;
    points.push(point);
  }
  return points;
}

// A shape from anywhere (islandShape, a save, a snapshot) as a fresh copy made
// only of finite numbers, or null when any field or point is malformed.
function readShape(shape) {
  return readOnce(shape, ({ x, y, z, r, rings, lip, base, tip }) => {
    if (!finite(x) || !finite(y) || !finite(z) || !finite(r)) return null;
    if (!Array.isArray(rings) || rings.length !== RINGS) return null;
    const top = [];
    for (let j = 0; j < RINGS; j++) {
      const ring = readPoints(rings[j], SECTORS);
      if (ring === null) return null;
      top.push(ring);
    }
    const body = {
      x,
      y,
      z,
      r,
      rings: top,
      lip: readPoints(lip, SECTORS),
      base: readPoints(base, SECTORS),
      tip: readPoint(tip),
    };
    return body.lip && body.base && body.tip ? body : null;
  });
}

// The sector whose rays bound the direction (dx, dz), inclusive of both rays.
function sectorOf(dx, dz) {
  for (let i = 0; i < SECTORS; i++)
    if (cosine(i) * dz - sine(i) * dx >= 0 && cosine(i + 1) * dz - sine(i + 1) * dx <= 0) return i;
  return 0;
}

// Search the sector holding the point and its two neighbours, in that order,
// so a point on a seam is found whichever side the rounding puts it.
function surfaceAt(shape, x, z, faces) {
  if (!finite(x) || !finite(z)) return null;
  const body = readShape(shape);
  if (body === null) return null;
  const dx = x - body.x;
  const dz = z - body.z;
  const reach = body.r * REACH;
  if (dx * dx + dz * dz > reach * reach) return null;
  const p = [x, 0, z];
  const home = sectorOf(dx, dz);
  for (const i of [home, (home + 1) % SECTORS, (home + SECTORS - 1) % SECTORS])
    for (const face of faces(body, i)) {
      const height = heightIn(face, p);
      if (height !== null) return height;
    }
  return null;
}

// The top height at (x, z), or null off the top or for bad arguments.
export function shapeGroundAt(shape, x, z) {
  return surfaceAt(shape, x, z, topFaces);
}

// The underside height at (x, z), or null off the body or for bad arguments.
export function shapeCeilingAt(shape, x, z) {
  return surfaceAt(shape, x, z, undersideFaces);
}
