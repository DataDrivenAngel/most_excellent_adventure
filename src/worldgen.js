// Seeded island layout for the open sky, as plain descriptors. Pure and
// headless: no Three.js, no DOM, no clock, no Math.random, no module state.
// Layout numbers use only integer ops, + - * / on doubles, Math.floor and
// Math.PI, so every JavaScript engine gives identical results. See
// plans/world-generation.md for the reasoning and the proofs.

// Side of a square cell in metres. A cell holds at most one generated island.
export const CELL_SIZE = 96;
// Cell indices are integers in [-MAX_CELL, MAX_CELL - 1]; positions outside
// [-WORLD_LIMIT, WORLD_LIMIT) are rejected.
export const MAX_CELL = 0x100000;
export const WORLD_LIMIT = MAX_CELL * CELL_SIZE;
// Largest outline factor of island() in terrain.js (1 + 0.17 + 0.09): the
// footprint radius is FOOTPRINT * r.
export const FOOTPRINT = 1.26;
// Clear air kept between two footprints: the widest buildable hull (11 m)
// plus 2.5 m a side.
export const SHIP_GAP = 16;
// Extra distance (m) from a footprint to its cell edge, absorbing rounding.
const EDGE_SLACK = 0.5;
// Generated island radius band in metres.
export const MIN_RADIUS = 5;
export const MAX_RADIUS = 22;
// Chance that a cell holds an island.
export const FILL = 0.75;
// Heights (m) the starter ship can hold its deck level with at every moment
// of the hover bob, with 0.5 m spare inside the -12 m to 12 m flight band.
export const DECK_LOW = -11;
export const DECK_HIGH = 11;
// An island top lies between y - RISE_LOW * r and y + RISE_HIGH * r (the
// bounds of the rise term in island()).
export const RISE_LOW = 0.32;
export const RISE_HIGH = 0.22;
// The outline phase is a whole number of these steps (1 to PHASE_STEPS - 1),
// so a 32-sector outline can later use a fixed sine table.
export const PHASE_STEP = Math.PI / 16;
const PHASE_STEPS = 32;
// The home cells, cx and cz in [HOME_MIN, HOME_MAX], keep the authored islands
// and docks and get no generated island.
export const HOME_MIN = -1;
export const HOME_MAX = 0;
// Largest radius islandsNear accepts, so one call scans at most 22 cells a
// side, plus the rest of any reserved zone it touches.
export const MAX_QUERY_RADIUS = 1000;
// The four islands of terrain.js, copied as plain descriptors.
export const AUTHORED = Object.freeze(
  [
    { id: "home:0", x: 1, y: 0, z: 12, r: 3, phase: 0, authored: true },
    { id: "home:1", x: -6, y: -4, z: -53, r: 21, phase: 1, authored: true },
    { id: "home:2", x: 43, y: -2, z: -22, r: 15, phase: 2, authored: true },
    { id: "home:3", x: 30, y: 0, z: 26, r: 17, phase: 3, authored: true },
  ].map((island) => Object.freeze(island)),
);
// Rectangles of cells (bounds inclusive) where nothing is generated. A zone's
// own islands come back from the cells holding their centres, and each one's
// footprint lies inside its zone. Add a landmark here, not in the code below.
export const RESERVED = Object.freeze([
  Object.freeze({
    id: "home",
    minCx: HOME_MIN,
    maxCx: HOME_MAX,
    minCz: HOME_MIN,
    maxCz: HOME_MAX,
    islands: AUTHORED,
  }),
]);

// Hash draw indices, one per layout number.
const DRAW_PRESENT = 0;
const DRAW_RADIUS = 1;
const DRAW_X = 2;
const DRAW_Z = 3;
const DRAW_HEIGHT = 4;
const DRAW_PHASE = 5;
// Golden-ratio constant that separates the chained hash inputs.
const GOLDEN = 0x9e3779b9;
// Arbitrary distinct keys, one per coordinate, so cx and cz pass through
// different bijections and swapping them gives a different hash.
const KEY_CX = 0x68e31da4;
const KEY_CZ = 0xb5297a4d;
const KEY_INDEX = 0x1b56c4e9;

// MurmurHash3 32-bit finaliser.
function fmix32(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

// A non-number counts as 0, so no argument can throw or run caller code; a
// number counts as its 32-bit integer, as ^ reads it.
const word = (value) => (typeof value === "number" ? value : 0);
const fold = (h, value) => fmix32(((h ^ value) + GOLDEN) >>> 0);
const mixIn = (h, value, key) => fold(h, fmix32((word(value) ^ key) >>> 0));

// Unsigned 32-bit hash of (seed, cx, cz, index), for any arguments. Integer
// ops only. Each coordinate is mixed on its own before it meets the state, and
// the seed is folded in last, so no change of seed can undo a fixed change of
// one coordinate: a sibling seed is not a rearranged world (see the design
// note).
export function hash32(seed, cx, cz, index) {
  const inner = mixIn(mixIn(mixIn(0, cx, KEY_CX), cz, KEY_CZ), index, KEY_INDEX);
  return fold(inner, word(seed));
}

const isSeed = (seed) => Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff;
const isCell = (c) => Number.isInteger(c) && c >= -MAX_CELL && c < MAX_CELL;
const isPosition = (v) => Number.isFinite(v) && v >= -WORLD_LIMIT && v < WORLD_LIMIT;
const zoneAt = (cx, cz) =>
  RESERVED.find(
    (zone) => cx >= zone.minCx && cx <= zone.maxCx && cz >= zone.minCz && cz <= zone.maxCz,
  );
// Division by 96 rounds correctly, so no value just below a cell edge rounds up
// across it (see the design note). Adding 0 turns -0 into 0, so a cell
// survives a JSON round trip.
const cellIndex = (v) => Math.floor(v / CELL_SIZE) + 0;

// Distance an island keeps from every edge of its own cell. A radius outside
// [MIN_RADIUS, MAX_RADIUS], or not a number, gets the margin of the largest
// island. The typeof test comes first so that no comparison coerces an object.
export function cellMargin(r) {
  const inBand = typeof r === "number" && r >= MIN_RADIUS && r <= MAX_RADIUS;
  const radius = inBand ? r : MAX_RADIUS;
  return FOOTPRINT * radius + SHIP_GAP / 2 + EDGE_SLACK;
}

// The cell holding a world position, or null for a non-number, non-finite or
// out-of-world coordinate.
export function cellOf(x, z) {
  if (!isPosition(x) || !isPosition(z)) return null;
  return { cx: cellIndex(x), cz: cellIndex(z) };
}

// The islands of one cell as descriptors { id, x, y, z, r, phase, authored }.
// A reserved cell gives the authored islands centred in it, in table order;
// any other cell gives [] or one generated island. Invalid arguments give [].
export function cellIslands(seed, cx, cz) {
  if (!isSeed(seed) || !isCell(cx) || !isCell(cz)) return [];
  const zone = zoneAt(cx, cz);
  if (zone)
    return zone.islands
      .filter((island) => cellIndex(island.x) === cx && cellIndex(island.z) === cz)
      .map((island) => ({ ...island }));
  const draw = (index) => hash32(seed, cx, cz, index) / 0x100000000;
  if (draw(DRAW_PRESENT) >= FILL) return [];
  const size = draw(DRAW_RADIUS);
  const r = MIN_RADIUS + (MAX_RADIUS - MIN_RADIUS) * size * size;
  const margin = cellMargin(r);
  const span = CELL_SIZE - 2 * margin;
  const x = cx * CELL_SIZE + margin + span * draw(DRAW_X);
  const z = cz * CELL_SIZE + margin + span * draw(DRAW_Z);
  const low = DECK_LOW + RISE_LOW * r;
  const high = DECK_HIGH - RISE_HIGH * r;
  const y = low + (high - low) * draw(DRAW_HEIGHT);
  const phase = PHASE_STEP * (1 + Math.floor(draw(DRAW_PHASE) * (PHASE_STEPS - 1)));
  return [{ id: `cell:${cx}:${cz}`, x, y, z, r, phase, authored: false }];
}

// True when an island's footprint reaches the circle of `radius` around (x, z).
function reaches(island, x, z, radius) {
  const dx = island.x - x;
  const dz = island.z - z;
  const reach = radius + FOOTPRINT * island.r;
  return dx * dx + dz * dz <= reach * reach;
}

// Every island whose footprint reaches the circle of `radius` around (x, z),
// authored and generated alike, by cell (cz ascending, then cx ascending) and
// in cellIslands order within a cell. Invalid arguments give [].
export function islandsNear(seed, x, z, radius) {
  if (!isSeed(seed) || !isPosition(x) || !isPosition(z)) return [];
  if (!Number.isFinite(radius) || radius < 0 || radius > MAX_QUERY_RADIUS) return [];
  let x0 = Math.max(-MAX_CELL, cellIndex(x - radius));
  let x1 = Math.min(MAX_CELL - 1, cellIndex(x + radius));
  let z0 = Math.max(-MAX_CELL, cellIndex(z - radius));
  let z1 = Math.min(MAX_CELL - 1, cellIndex(z + radius));
  // A zone island's footprint may cross into a neighbouring cell of its zone,
  // so a query that touches a zone scans all of it.
  for (const zone of RESERVED)
    if (zone.minCx <= x1 && zone.maxCx >= x0 && zone.minCz <= z1 && zone.maxCz >= z0) {
      x0 = Math.min(x0, zone.minCx);
      x1 = Math.max(x1, zone.maxCx);
      z0 = Math.min(z0, zone.minCz);
      z1 = Math.max(z1, zone.maxCz);
    }
  const found = [];
  for (let cz = z0; cz <= z1; cz++)
    for (let cx = x0; cx <= x1; cx++)
      for (const island of cellIslands(seed, cx, cz))
        if (reaches(island, x, z, radius)) found.push(island);
  return found;
}
