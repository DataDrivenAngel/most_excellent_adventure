import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ALTITUDE_CEILING, ALTITUDE_FLOOR, createState, step, toggleHelm } from "../src/sim.js";
import { docks, islands } from "../src/terrain.js";
import * as worldgen from "../src/worldgen.js";
import {
  AUTHORED,
  CELL_SIZE,
  cellIslands,
  cellMargin,
  cellOf,
  DECK_HIGH,
  DECK_LOW,
  FOOTPRINT,
  HOME_MAX,
  HOME_MIN,
  hash32,
  islandsNear,
  MAX_CELL,
  MAX_QUERY_RADIUS,
  MAX_RADIUS,
  MIN_RADIUS,
  PHASE_STEP,
  RESERVED,
  RISE_HIGH,
  RISE_LOW,
  SHIP_GAP,
  WORLD_LIMIT,
} from "../src/worldgen.js";

// Roadmap sec 12: a repeatable island layout from a region seed. worldgen.js is
// pure: the same seed and cell always give the same plain descriptors, and no
// generated island overlaps another, the authored home islands or a dock
// approach. See plans/world-generation.md.

const KEYS = ["id", "x", "y", "z", "r", "phase", "authored"];

const SEEDS = [0, 1, 7, 20261217, 0xffffffff];
// Clear radius (m) around each dock that the design note reserves for approach.
const DOCK_APPROACH = 40;
const roundTrip = (value) => JSON.parse(JSON.stringify(value));

// A square block of cells as { cx, cz, islands }, cz outer, cx inner.
function block(seed, x0, z0, size) {
  const cells = [];
  for (let cz = z0; cz < z0 + size; cz++)
    for (let cx = x0; cx < x0 + size; cx++)
      cells.push({ cx, cz, islands: cellIslands(seed, cx, cz) });
  return cells;
}

// The same block with the authored islands of the reserved zones left out.
const generatedBlock = (seed, x0, z0, size) =>
  block(seed, x0, z0, size).map((c) => ({ ...c, islands: c.islands.filter((i) => !i.authored) }));

// Jitter fraction in [0, 1) of a coordinate inside its cell's margin.
function offset(value, cell, r) {
  const margin = cellMargin(r);
  return (value - cell * CELL_SIZE - margin) / (CELL_SIZE - 2 * margin);
}

// Rim gap between two footprints, less the ship gap. Positive means clear.
function clearance(a, b) {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz) - FOOTPRINT * (a.r + b.r) - SHIP_GAP;
}

test("a cell gives the same plain descriptors on every call and after JSON", () => {
  for (const seed of SEEDS)
    for (const { cx, cz, islands: first } of block(seed, -6, -6, 12)) {
      assert.deepEqual(cellIslands(seed, cx, cz), first);
      assert.deepEqual(roundTrip(first), first);
      for (const island of first) assert.deepEqual(Object.keys(island), KEYS);
    }
});

test("pinned layout for seed 20261217", () => {
  // Golden values. Changing the hash, a draw index or a band constant changes
  // every saved world for every seed: update these only on purpose, and say so.
  assert.equal(hash32(20261217, 1, 0, 0), 3040911592);
  assert.equal(hash32(0, 0, 0, 0), 1660305938);
  assert.equal(hash32(0xffffffff, -MAX_CELL, MAX_CELL - 1, 5), 4283648373);
  assert.deepEqual(cellIslands(20261217, 1, 0), [
    {
      id: "cell:1:0",
      x: 124.66786951934277,
      y: 7.0752714256033045,
      z: 72.03766116461595,
      r: 10.758782044133604,
      phase: 0.7853981633974483,
      authored: false,
    },
  ]);
  assert.deepEqual(cellIslands(20261217, -40, -41), [
    {
      id: "cell:-40:-41",
      x: -3799.0797079759577,
      y: -7.216802092234408,
      z: -3873.6399042328508,
      r: 5.109533998068425,
      phase: 4.123340357836604,
      authored: false,
    },
  ]);
  assert.deepEqual(cellIslands(20261217, 123457, -654321), [
    {
      id: "cell:123457:-654321",
      x: 11851902.327509565,
      y: 3.236811142885175,
      z: -62814784.926504955,
      r: 12.86775277360489,
      phase: 4.516039439535327,
      authored: false,
    },
  ]);
  assert.deepEqual(cellIslands(20261217, 0, 2), []); // an empty cell
  // A home cell gives the authored islands whose centre lies in it.
  assert.deepEqual(cellIslands(20261217, 0, 0), [{ ...AUTHORED[0] }, { ...AUTHORED[3] }]);
});

test("different seeds give different layouts and neighbouring cells differ", () => {
  const layouts = SEEDS.map((seed) => JSON.stringify(block(seed, 2, 2, 8)));
  assert.equal(new Set(layouts).size, SEEDS.length);
  for (const seed of SEEDS) {
    const cells = block(seed, -20, -20, 40);
    const at = new Map(cells.map((c) => [`${c.cx},${c.cz}`, c.islands[0]]));
    for (const {
      cx,
      cz,
      islands: [a],
    } of cells) {
      if (!a) continue;
      for (const [dx, dz] of [
        [1, 0],
        [0, 1],
        [1, 1],
        [1, -1],
      ]) {
        const b = at.get(`${cx + dx},${cz + dz}`);
        if (!b) continue;
        const sameOffset =
          offset(a.x, cx, a.r) === offset(b.x, cx + dx, b.r) &&
          offset(a.z, cz, a.r) === offset(b.z, cz + dz, b.r);
        assert.ok(!sameOffset && a.r !== b.r, `${a.id} repeats ${b.id}`);
      }
    }
  }
});

// MurmurHash3's 32-bit finaliser and its inverse (the multipliers' inverses
// mod 2^32 are 0x7ed1b41d and 0xa5cb9243). They build the sibling seeds of the
// first hash, which entered the seed as fmix32(seed) XORed with the raw cx.
function fmix32(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function unfmix32(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 0x7ed1b41d) >>> 0;
  h ^= (h >>> 13) ^ (h >>> 26);
  h = Math.imul(h, 0xa5cb9243) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

// The radius of a cell's island, or null for an empty cell.
const radiusAt = (seed, cx, cz) => cellIslands(seed, cx, cz)[0]?.r ?? null;
const sameCell = (a, b) =>
  (a === null && b === null) || (a !== null && b !== null && Math.abs(a - b) < 0.5);

test("a sibling seed's world is not a rearrangement of the first world", () => {
  assert.equal(unfmix32(fmix32(20261217)), 20261217);
  // Cells (cx, cz) of two unrelated seeds agree on presence and on r within
  // 0.5 m about 11 % of the time. A rearranged world agrees 100 %.
  const BOUND = 0.2;
  const cells = [];
  for (let cz = 2; cz < 42; cz++) for (let cx = 2; cx < 42; cx++) cells.push([cx, cz]);
  for (const seed of [0, 7, 20261217])
    for (const d of [1, 2, 64]) {
      const siblings = [unfmix32(fmix32(seed) ^ d), (seed ^ d) >>> 0, (seed + d) >>> 0];
      const moves = {
        columns: (cx, cz, k) => [cx ^ d, cz, k],
        rows: (cx, cz, k) => [cx, cz ^ d, k],
        draws: (cx, cz, k) => [cx, cz, k ^ d],
      };
      for (const other of siblings)
        for (const [name, move] of Object.entries(moves)) {
          let equalDraws = 0;
          let agree = 0;
          for (const [cx, cz] of cells) {
            for (let k = 0; k < 6; k++)
              if (hash32(other, cx, cz, k) === hash32(seed, ...move(cx, cz, k))) equalDraws++;
            const [mx, mz] = move(cx, cz, 0);
            if (sameCell(radiusAt(other, cx, cz), radiusAt(seed, mx, mz))) agree++;
          }
          const label = `seed ${other} against seed ${seed} with ${name} moved by ${d}`;
          assert.equal(equalDraws, 0, `${label}: ${equalDraws} equal draws`);
          if (name !== "draws") assert.ok(agree / cells.length <= BOUND, `${label}: ${agree}`);
        }
    }
});

test("every island is finite, in band and inside its own cell's margin", () => {
  let count = 0;
  for (const seed of SEEDS) {
    const ids = new Set(AUTHORED.map((a) => a.id));
    const cells = [
      ...generatedBlock(seed, -25, -25, 50),
      ...block(seed, MAX_CELL - 3, -MAX_CELL, 3),
      ...block(seed, -MAX_CELL, MAX_CELL - 3, 3),
    ];
    for (const { cx, cz, islands: found } of cells) {
      assert.ok(found.length <= 1);
      for (const island of found) {
        count++;
        const { x, y, z, r, phase } = island;
        for (const v of [x, y, z, r, phase]) assert.ok(Number.isFinite(v));
        assert.ok(r >= MIN_RADIUS && r <= MAX_RADIUS, `${island.id} r ${r}`);
        // The whole top stays inside the deck band the starter ship can reach.
        assert.ok(y - RISE_LOW * r >= DECK_LOW && y + RISE_HIGH * r <= DECK_HIGH, `${island.id}`);
        const steps = phase / PHASE_STEP;
        assert.ok(Math.abs(steps - Math.round(steps)) < 1e-12 && steps >= 1 && steps <= 31);
        const margin = cellMargin(r);
        for (const [v, c] of [
          [x, cx],
          [z, cz],
        ]) {
          assert.ok(v >= c * CELL_SIZE + margin, `${island.id} below margin`);
          assert.ok(v <= (c + 1) * CELL_SIZE - margin, `${island.id} above margin`);
        }
        assert.ok(!ids.has(island.id), `duplicate ${island.id}`);
        ids.add(island.id);
      }
    }
  }
  assert.ok(count > 5 * 2000 * 0.6, `only ${count} islands`);
});

test("no island overlaps an island in any of its eight neighbouring cells", () => {
  for (const seed of SEEDS) {
    const cells = generatedBlock(seed, -25, -25, 50);
    const at = new Map(cells.map((c) => [`${c.cx},${c.cz}`, c.islands[0]]));
    let pairs = 0;
    for (const {
      cx,
      cz,
      islands: [a],
    } of cells) {
      if (!a) continue;
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          const b = (dx || dz) && at.get(`${cx + dx},${cz + dz}`);
          if (!b) continue;
          pairs++;
          assert.ok(clearance(a, b) > 0, `${a.id} overlaps ${b.id}`);
        }
    }
    assert.ok(pairs > 5000);
  }
});

test("the authored descriptors equal terrain.js, phase included", () => {
  assert.equal(AUTHORED.length, islands.length);
  AUTHORED.forEach((a, k) => {
    const land = islands[k];
    assert.deepEqual([a.x, a.y, a.z, a.r], [land.x, land.y, land.z, land.r]);
    // terrain.js does not keep the phase, so rebuild its rim from the
    // descriptor with island()'s own formula and compare vertex by vertex.
    land.cliffs.forEach(([[rim]], i) => {
      const angle = (i * 2 * Math.PI) / 32;
      const radius =
        a.r * (1 + 0.17 * Math.sin(3 * angle + a.phase) + 0.09 * Math.cos(7 * angle - a.phase));
      const dx = radius * Math.cos(angle);
      const dz = radius * Math.sin(angle);
      const rise =
        a.phase === 0
          ? 0
          : a.r *
            (0.13 * Math.sin(dx * 0.32) * Math.cos(dz * 0.27) +
              0.09 * Math.sin(angle + a.phase) -
              0.1);
      assert.ok(Math.abs(rim.x - (a.x + dx)) < 1e-9, `${a.id} rim ${i} x`);
      assert.ok(Math.abs(rim.y - (a.y + rise)) < 1e-9, `${a.id} rim ${i} y`);
      assert.ok(Math.abs(rim.z - (a.z + dz)) < 1e-9, `${a.id} rim ${i} z`);
    });
  });
  assert.ok(Object.isFrozen(AUTHORED) && AUTHORED.every(Object.isFrozen));
});

test("the footprint and rise factors bound the authored islands' real geometry", () => {
  islands.forEach((land, k) => {
    const { phase } = AUTHORED[k];
    for (const faces of [...land.wedges, ...land.cliffs])
      for (const face of faces)
        for (const v of face) {
          const dx = v.x - land.x;
          const dz = v.z - land.z;
          assert.ok(Math.sqrt(dx * dx + dz * dz) <= FOOTPRINT * land.r + 1e-9);
        }
    if (phase === 0) return;
    for (const faces of land.wedges)
      for (const face of faces)
        for (const v of face) {
          assert.ok(v.y >= land.y - RISE_LOW * land.r - 1e-9, `top below band on ${k}`);
          assert.ok(v.y <= land.y + RISE_HIGH * land.r + 1e-9, `top above band on ${k}`);
        }
  });
});

test("the starter ship can hold its deck level with every height in the deck band", () => {
  assert.ok(DECK_LOW > ALTITUDE_FLOOR && DECK_HIGH < ALTITUDE_CEILING);
  for (const [lift, check] of [
    [1, (y) => y >= DECK_HIGH],
    [-1, (y) => y <= DECK_LOW],
  ]) {
    const s = createState();
    toggleHelm(s);
    for (let i = 0; i < 600; i++) step(s, { lift }); // reach the band edge
    for (let i = 0; i < 1200; i++) {
      step(s, { lift });
      assert.ok(check(s.ship.pos.y), `lift ${lift}: deck at ${s.ship.pos.y}`);
    }
  }
});

test("the home cells hold only the authored islands and nothing intrudes on them", () => {
  const edge = (HOME_MAX + 1) * CELL_SIZE; // the home square is [-edge, edge)
  assert.equal(HOME_MIN * CELL_SIZE, -edge);
  for (const seed of SEEDS) {
    for (const { cx, cz, islands: found } of block(seed, -4, -4, 8)) {
      const home = cx >= HOME_MIN && cx <= HOME_MAX && cz >= HOME_MIN && cz <= HOME_MAX;
      if (home) assert.ok(found.every((i) => i.authored));
      else assert.ok(found.every((i) => !i.authored));
      for (const island of found.filter((i) => !i.authored)) {
        const dx = Math.max(-edge - island.x, 0, island.x - edge);
        const dz = Math.max(-edge - island.z, 0, island.z - edge);
        assert.ok(Math.sqrt(dx * dx + dz * dz) >= FOOTPRINT * island.r + SHIP_GAP / 2);
        for (const a of AUTHORED) assert.ok(clearance(a, island) > 0, `${island.id} near ${a.id}`);
        for (const dock of docks) {
          const gap = Math.hypot(island.x - dock.x, island.z - dock.z);
          assert.ok(gap - FOOTPRINT * island.r > DOCK_APPROACH, `${island.id} on a dock approach`);
        }
      }
    }
    // A query over the home square finds the authored four and nothing else,
    // in cell order: (-1, -1), (0, -1), then (0, 0).
    const home = islandsNear(seed, 0, 0, 40);
    assert.deepEqual(
      home.map((i) => i.id),
      ["home:1", "home:2", "home:0", "home:3"],
    );
  }
  for (const dock of docks) {
    const d = DOCK_APPROACH;
    assert.ok(dock.x - d >= -edge && dock.x + d < edge && dock.z - d >= -edge && dock.z + d < edge);
  }
});

test("the reserved zones are a frozen table whose islands come back from their cells", () => {
  assert.ok(Object.isFrozen(RESERVED) && RESERVED.every(Object.isFrozen));
  assert.deepEqual(
    RESERVED.map((zone) => Object.keys(zone)),
    [["id", "minCx", "maxCx", "minCz", "maxCz", "islands"]],
  );
  const [home] = RESERVED;
  assert.deepEqual(
    [home.id, home.minCx, home.maxCx, home.minCz, home.maxCz, home.islands],
    ["home", HOME_MIN, HOME_MAX, HOME_MIN, HOME_MAX, AUTHORED],
  );
  for (const zone of RESERVED)
    for (const island of zone.islands) {
      assert.equal(island.authored, true);
      assert.deepEqual(Object.keys(island), KEYS);
      // The whole footprint lies in the zone, so a query that touches the
      // footprint touches the zone.
      const reach = FOOTPRINT * island.r;
      assert.ok(island.x - reach >= zone.minCx * CELL_SIZE, island.id);
      assert.ok(island.x + reach < (zone.maxCx + 1) * CELL_SIZE, island.id);
      assert.ok(island.z - reach >= zone.minCz * CELL_SIZE, island.id);
      assert.ok(island.z + reach < (zone.maxCz + 1) * CELL_SIZE, island.id);
    }
  for (const seed of SEEDS) {
    const fromCells = block(seed, HOME_MIN, HOME_MIN, HOME_MAX - HOME_MIN + 1).flatMap(
      (c) => c.islands,
    );
    assert.deepEqual(
      fromCells.map((i) => i.id),
      ["home:1", "home:2", "home:0", "home:3"],
    );
    for (const island of fromCells) {
      const original = AUTHORED.find((a) => a.id === island.id);
      assert.deepEqual(island, { ...original });
      assert.notEqual(island, original); // a fresh copy
      assert.deepEqual(cellOf(island.x, island.z), cellOf(original.x, original.z));
    }
  }
});

test("a second reserved zone removes generated islands there and nowhere else", async () => {
  const source = readFileSync(new URL("../src/worldgen.js", import.meta.url), "utf8");
  const table = "export const RESERVED = Object.freeze([";
  assert.equal(source.split(table).length, 2);
  // A scratch copy of the module with one more zone in its table: cells 5 to 7
  // by -3 to -2 hold one authored landmark, centred in cell (6, -3).
  const landmark = { id: "test:0", x: 600, y: 0, z: -250, r: 10, phase: 1, authored: true };
  const zone = `Object.freeze({ id: "test", minCx: 5, maxCx: 7, minCz: -3, maxCz: -2,
    islands: Object.freeze([Object.freeze(${JSON.stringify(landmark)})]) }),`;
  const copy = source.replace(table, `${table}\n${zone}`);
  const scratch = await import(`data:text/javascript,${encodeURIComponent(copy)}`);
  assert.equal(scratch.RESERVED.length, RESERVED.length + 1);
  const inZone = (cx, cz) => cx >= 5 && cx <= 7 && cz >= -3 && cz <= -2;
  for (const seed of SEEDS) {
    let moved = 0;
    for (let cz = -8; cz < 4; cz++)
      for (let cx = 0; cx < 12; cx++) {
        const before = cellIslands(seed, cx, cz);
        const after = scratch.cellIslands(seed, cx, cz);
        if (!inZone(cx, cz)) assert.deepEqual(after, before, `cell ${cx}, ${cz}`);
        else {
          moved += before.length;
          assert.deepEqual(after, cx === 6 && cz === -3 ? [landmark] : []);
        }
      }
    assert.ok(moved > 0, `seed ${seed} had no generated island in the zone`);
    // One query path: islandsNear finds the landmark like any other island.
    const near = scratch.islandsNear(seed, 600, -250, 150);
    assert.ok(near.some((i) => i.id === "test:0"));
    for (const island of near) {
      const { cx, cz } = cellOf(island.x, island.z);
      assert.ok(island.authored || !inZone(cx, cz), `${island.id} in the new zone`);
    }
  }
});

// Brute force: every cell in a generous box, kept when the footprint reaches
// the circle, sorted into the documented order.
function bruteNear(seed, x, z, radius) {
  const reach = (i) => Math.hypot(i.x - x, i.z - z) <= radius + FOOTPRINT * i.r;
  const span = Math.ceil(radius / CELL_SIZE) + 2;
  const home = cellOf(x, z);
  const found = [];
  for (let cx = home.cx + span; cx >= home.cx - span; cx--)
    for (let cz = home.cz + span; cz >= home.cz - span; cz--)
      for (const i of cellIslands(seed, cx, cz)) if (reach(i)) found.push({ i, cx, cz });
  found.sort((a, b) => a.cz - b.cz || a.cx - b.cx);
  return found.map((f) => f.i);
}

const QUERIES = [
  [0, 0, 0],
  [1, 12, 0], // inside the practice island
  [95.5, -96, 30],
  [-96, 96, 150],
  [200, 300, 0],
  [-1234.5, 777.25, 150],
  [4321, -8765, 300],
  [96 * 7, 96 * -3, 96],
  [0, 0, MAX_QUERY_RADIUS],
  [15, -53, 0], // cell (0, -1), on home:1, whose centre is in cell (-1, -1)
  [-90, 50, 10], // cell (-1, 0), which holds no authored centre
  [WORLD_LIMIT - 1, -WORLD_LIMIT, 200],
];

test("islandsNear returns exactly the islands in reach, in the documented order", () => {
  let total = 0;
  for (const seed of SEEDS)
    for (const [x, z, radius] of QUERIES) {
      const near = islandsNear(seed, x, z, radius);
      total += near.length;
      assert.deepEqual(near, bruteNear(seed, x, z, radius), `seed ${seed} at ${x}, ${z}`);
    }
  assert.ok(total > 100);
});

test("islandsNear does not depend on earlier calls or on callers mutating results", () => {
  const seed = 7;
  const forward = QUERIES.map(([x, z, r]) => islandsNear(seed, x, z, r));
  for (const list of forward) for (const island of list) island.x = Number.NaN;
  const backward = QUERIES.toReversed().map(([x, z, r]) => islandsNear(seed, x, z, r));
  const fresh = QUERIES.map(([x, z, r]) => islandsNear(seed, x, z, r));
  assert.deepEqual(backward.toReversed(), fresh);
  assert.deepEqual(islandsNear(seed, 1, 12, 0), [{ ...AUTHORED[0] }]);
  assert.ok(fresh.flat().every((i) => Number.isFinite(i.x)));
});

test("the jitter is evenly spread, without stripes, over 10,000 cells", () => {
  const cells = block(20261217, -50, 30, 100);
  const rows = new Map();
  const xs = [];
  const zs = [];
  const rs = [];
  for (const {
    cx,
    cz,
    islands: [island],
  } of cells) {
    if (!island) continue;
    const ox = offset(island.x, cx, island.r);
    const oz = offset(island.z, cz, island.r);
    xs.push(ox);
    zs.push(oz);
    rs.push(island.r);
    rows.set(`${cx},${cz}`, ox);
  }
  assert.ok(xs.length > 7000);
  for (const values of [xs, zs]) {
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    const variance = values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / values.length;
    assert.ok(Math.abs(mean - 0.5) < 0.01, `mean ${mean}`);
    assert.ok(Math.abs(variance - 1 / 12) < 0.005, `variance ${variance}`);
  }
  // Lag-one correlation along x: stripes would show as a strong correlation.
  let sum = 0;
  let n = 0;
  for (const [key, ox] of rows) {
    const [cx, cz] = key.split(",").map(Number);
    const next = rows.get(`${cx + 1},${cz}`);
    if (next === undefined) continue;
    sum += (ox - 0.5) * (next - 0.5) * 12;
    n++;
  }
  assert.ok(Math.abs(sum / n) < 0.05, `correlation ${sum / n}`);
  // The x, z and size draws are independent. With about 7,500 islands an
  // unrelated pair correlates within about 0.012 (one standard deviation);
  // the bound is 0.04. Reusing one draw for x and z on the big islands alone
  // (r > 18, about 13 % of them) gives about 0.13.
  for (const [a, b, name] of [
    [xs, zs, "x and z"],
    [rs, xs, "r and x"],
    [rs, zs, "r and z"],
  ])
    assert.ok(Math.abs(correlation(a, b)) < 0.04, `${name}: ${correlation(a, b)}`);
});

function correlation(a, b) {
  const mean = (values) => values.reduce((s, v) => s + v, 0) / values.length;
  const ma = mean(a);
  const mb = mean(b);
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let k = 0; k < a.length; k++) {
    ab += (a[k] - ma) * (b[k] - mb);
    aa += (a[k] - ma) * (a[k] - ma);
    bb += (b[k] - mb) * (b[k] - mb);
  }
  return ab / Math.sqrt(aa * bb);
}

test("cellOf maps positions to integer cells and survives JSON", () => {
  assert.deepEqual(cellOf(0, 0), { cx: 0, cz: 0 });
  assert.deepEqual(cellOf(-0, -0), roundTrip(cellOf(-0, -0)));
  assert.deepEqual(cellOf(95.999, -0.001), { cx: 0, cz: -1 });
  assert.deepEqual(cellOf(96, -96), { cx: 1, cz: -1 });
  assert.deepEqual(cellOf(-WORLD_LIMIT, WORLD_LIMIT - 1e-6), { cx: -MAX_CELL, cz: MAX_CELL - 1 });
  assert.equal(cellOf(WORLD_LIMIT, 0), null);
  assert.equal(cellOf(0, -WORLD_LIMIT - 1), null);
});

// The largest double below v (v > 0).
function below(v) {
  const bits = new BigInt64Array(new Float64Array([v]).buffer);
  bits[0] -= 1n;
  return new Float64Array(bits.buffer)[0];
}

test("a position just below a cell edge stays in the lower cell", () => {
  for (const k of [1, 2, 3, 7, 1000, 12345, 2 ** 19, 2 ** 20 - 1, 2 ** 20]) {
    const edge = k * CELL_SIZE;
    assert.equal(cellOf(below(edge), 0).cx, k - 1, `below ${edge}`);
    assert.equal(cellOf(-below(edge), 0).cx, -k, `above ${-edge}`);
    if (k < MAX_CELL) assert.equal(cellOf(edge, 0).cx, k);
  }
});

test("islandsNear keeps an island whose footprint just reaches the circle", () => {
  const seed = 20261217;
  const sample = [AUTHORED[1], ...block(seed, 3, 3, 4).flatMap((c) => c.islands)];
  for (const island of sample)
    for (const [ux, uz] of [
      [1, 0],
      [0, 1],
      [-0.6, 0.8],
      [-0.8, -0.6],
    ]) {
      const radius = 10;
      const reach = radius + FOOTPRINT * island.r;
      for (const [gap, expected] of [
        [-0.01, true],
        [0.01, false],
      ]) {
        const x = island.x + ux * (reach + gap);
        const z = island.z + uz * (reach + gap);
        const ids = islandsNear(seed, x, z, radius).map((i) => i.id);
        assert.equal(ids.includes(island.id), expected, `${island.id} at gap ${gap}`);
      }
    }
});

test("garbage arguments give null or an empty array, never a throw or NaN", () => {
  const junk = [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    "7",
    null,
    undefined,
  ];
  const badSeeds = [...junk, 1.5, -1, 2 ** 32];
  const badCells = [...junk, 1.5, MAX_CELL, -MAX_CELL - 1, 2 ** 32];
  const badPositions = [...junk, WORLD_LIMIT, -WORLD_LIMIT - 1, 2 ** 32];
  const badRadii = [...junk, -1, MAX_QUERY_RADIUS + 1, 2 ** 32];
  for (const seed of badSeeds) {
    assert.deepEqual(cellIslands(seed, 3, 3), []);
    assert.deepEqual(islandsNear(seed, 0, 0, 50), []);
  }
  for (const c of badCells) {
    assert.deepEqual(cellIslands(7, c, 3), []);
    assert.deepEqual(cellIslands(7, 3, c), []);
  }
  for (const v of badPositions) {
    assert.equal(cellOf(v, 0), null);
    assert.equal(cellOf(0, v), null);
    assert.deepEqual(islandsNear(7, v, 0, 50), []);
    assert.deepEqual(islandsNear(7, 0, v, 50), []);
  }
  for (const radius of badRadii) assert.deepEqual(islandsNear(7, 0, 0, radius), []);
  // The edge values that are valid for one argument but not another still work.
  assert.deepEqual(cellOf(1.5, -1), { cx: 0, cz: -1 });
  assert.ok(Array.isArray(cellIslands(7, -1, -2)));
  assert.deepEqual(islandsNear(7, -1, 12, 1.5), [{ ...AUTHORED[0] }]);
});

test("hash32 and cellMargin are total: junk counts as 0 or as the largest island", () => {
  const trap = {
    valueOf() {
      throw new Error("valueOf called");
    },
  };
  const junk = [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    "7",
    null,
    undefined,
    3n,
    Symbol("seed"),
    trap,
    [5],
    {},
  ];
  const args = [20261217, 3, -4, 2];
  for (const value of junk)
    for (let k = 0; k < 4; k++) {
      const withJunk = args.with(k, value);
      const withZero = args.with(k, 0);
      assert.equal(hash32(...withJunk), hash32(...withZero), `${String(value)} at ${k}`);
    }
  // A number counts as its 32-bit integer, as the ^ operator reads it.
  assert.equal(hash32(1.9, 3, -4, 2), hash32(1, 3, -4, 2));
  assert.equal(hash32(-1, 3, -4, 2), hash32(0xffffffff, 3, -4, 2));
  assert.equal(hash32(7, 3 + 2 ** 32, -4, 2), hash32(7, 3, -4, 2));
  assert.equal(hash32(), hash32(0, 0, 0, 0));
  const largest = cellMargin(MAX_RADIUS);
  assert.equal(largest, FOOTPRINT * MAX_RADIUS + SHIP_GAP / 2 + 0.5);
  for (const value of junk) assert.equal(cellMargin(value), largest, String(value));
  assert.equal(cellMargin(), largest);
  assert.equal(cellMargin(5), FOOTPRINT * 5 + SHIP_GAP / 2 + 0.5);
});

const throwing = (name) => ({
  [name]() {
    throw new Error(`${name} called`);
  },
});
const trapAll = new Proxy(
  {},
  Object.fromEntries(
    ["get", "has", "ownKeys", "getOwnPropertyDescriptor", "getPrototypeOf"].map((trap) => [
      trap,
      () => {
        throw new Error(`${trap} trap`);
      },
    ]),
  ),
);
const JUNK = [
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
  null,
  undefined,
  "1",
  true,
  [],
  {},
  1n,
  Symbol("junk"),
  throwing("valueOf"),
  throwing("toString"),
  trapAll,
];

// Every number anywhere inside a result is finite.
function assertFinite(value, where) {
  if (typeof value === "number") assert.ok(Number.isFinite(value), `${where}: ${value}`);
  else if (typeof value === "object" && value !== null)
    for (const [k, v] of Object.entries(value)) assertFinite(v, `${where}.${k}`);
}

test("every layout function is total and its result holds only finite numbers", () => {
  const calls = {
    cellIslands: [[7, 3, 3], []],
    cellMargin: [[12], cellMargin(MAX_RADIUS)],
    cellOf: [[10, -20], null],
    hash32: [[7, 3, -4, 2], undefined],
    islandsNear: [[7, 0, 0, 50], []],
  };
  // A new exported function must be added here.
  const exported = Object.entries(worldgen).filter(([, value]) => typeof value === "function");
  assert.deepEqual(
    exported.map(([name]) => name),
    Object.keys(calls),
  );
  for (const [name, call] of exported) {
    const [args, refusal] = calls[name];
    for (let k = 0; k < args.length; k++)
      for (const value of JUNK) {
        const result = call(...args.with(k, value));
        assertFinite(result, `${name} argument ${k}`);
        if (name === "hash32")
          assert.ok(Number.isInteger(result) && result >= 0 && result < 2 ** 32);
        else assert.deepEqual(result, refusal, `${name} argument ${k}`);
      }
  }
});

test("cellMargin gives a radius outside the band the margin of the largest island", () => {
  const margin = (r) => FOOTPRINT * r + SHIP_GAP / 2 + 0.5;
  assert.equal(cellMargin(MIN_RADIUS), margin(MIN_RADIUS));
  assert.equal(cellMargin(12), margin(12));
  assert.equal(cellMargin(MAX_RADIUS), margin(MAX_RADIUS));
  const outside = [
    MIN_RADIUS - 1e-9,
    0,
    -0,
    -5,
    -1e308,
    -Number.MAX_VALUE,
    MAX_RADIUS + 1e-9,
    1e308,
    Number.MAX_VALUE,
  ];
  for (const r of outside) assert.equal(cellMargin(r), margin(MAX_RADIUS), String(r));
});

// The source without comments. Strings and template literals are kept whole,
// so a "//" inside a string is not a comment and a banned name inside a string
// still counts. Regular expression literals are not parsed; neither module
// has one.
function stripComments(source) {
  let code = "";
  let quote = null;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quote !== null) {
      code += c;
      if (c === "\\") code += source[++i] ?? "";
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === "`") {
      quote = c;
      code += c;
    } else if (c === "/" && source[i + 1] === "/") {
      while (i + 1 < source.length && source[i + 1] !== "\n") i++;
    } else if (c === "/" && source[i + 1] === "*") {
      const close = source.indexOf("*/", i + 2);
      i = close < 0 ? source.length : close + 1;
      code += " ";
    } else code += c;
  }
  return code;
}

// Math members whose results the language standard defines exactly. Every
// other member (sin, sqrt, pow, random and the rest) is approximated or random,
// so engines could disagree on a world.
const MATH_ALLOWED = new Set(["PI", "SQRT1_2", "floor", "round", "min", "max", "imul"]);
// Names that reach a clock, a random source, the global object, or code built
// from strings.
const BANNED_NAMES = [
  "Date",
  "performance",
  "crypto",
  "process",
  "globalThis",
  "Reflect",
  "eval",
  "Function",
  "require",
];

// Every reason the code could compute differently on another engine.
function mathProblems(code) {
  const problems = [];
  if (code.includes("**")) problems.push("**");
  for (const name of BANNED_NAMES) if (new RegExp(`\\b${name}\\b`).test(code)) problems.push(name);
  // Each Math must be followed by "." and an allowed member, so destructuring,
  // Math[...], aliases and passing Math along are all refused.
  for (const { index } of code.matchAll(/\bMath\b/g)) {
    const member = /^\s*\.\s*([A-Za-z_$][\w$]*)/.exec(code.slice(index + 4));
    if (member === null || !MATH_ALLOWED.has(member[1]))
      problems.push(`Math${member ? `.${member[1]}` : code.slice(index + 4, index + 6)}`);
  }
  return problems;
}

// The modules a source imports, or a reason it may load other code.
function importsOf(code) {
  const specifiers = [...code.matchAll(/^\s*import\s[^;]*?\bfrom\s*["']([^"']+)["']/gm)].map(
    (match) => match[1],
  );
  const problems = [];
  if ((code.match(/\bfrom\s*["']/g) ?? []).length !== specifiers.length)
    problems.push("export from");
  if (/\bimport\s*\(/.test(code)) problems.push("import()");
  if (/\bimport\s*["']/.test(code)) problems.push("bare import");
  return { specifiers, problems };
}

const MODULE_IMPORTS = {
  "../src/worldgen.js": [],
  "../src/worldshape.js": ["./worldgen.js"],
};

test("the layout and shape modules use no engine-dependent maths and import only their own", () => {
  for (const [file, expected] of Object.entries(MODULE_IMPORTS)) {
    const code = stripComments(readFileSync(new URL(file, import.meta.url), "utf8"));
    assert.deepEqual(mathProblems(code), [], file);
    assert.deepEqual(importsOf(code), { specifiers: expected, problems: [] }, file);
  }
});

test("the maths and import scan catches each known way round it", () => {
  const caught = [
    "const { sin } = Math;",
    "const s = Math['sin'](1);",
    'const s = Math["s" + "in"](1);',
    "const M = Math; const s = M.sin(1);",
    "const s = Math . sin(1);",
    "const s = Math\n  .sin(1);",
    'const s = Reflect.get(Math, "sqrt")(2);',
    "const s = globalThis.Math.sqrt(2);",
    'const url = "http://x"; const s = Math.sin(1);',
    "const s = 2 ** 0.5;",
    "const s = Math.pow(2, 0.5);",
    "const s = Math.atan2(1, 1);",
    "const s = Math.random();",
    "const t = Date.now();",
    "const t = performance.now();",
    "const t = process.hrtime();",
    "crypto.getRandomValues(bytes);",
    'const f = Function("return 1");',
    'const f = eval("1");',
  ];
  for (const source of caught)
    assert.notDeepEqual(mathProblems(stripComments(source)), [], JSON.stringify(source));
  const loads = [
    'import { a } from "./aero.js";',
    'export { groundAt } from "./terrain.js";',
    'export * from "./terrain.js";',
    'const m = await import("./aero.js");',
    'import "./terrain.js";',
  ];
  for (const source of loads) {
    const { specifiers, problems } = importsOf(stripComments(source));
    assert.ok(specifiers.length > 0 || problems.length > 0, source);
  }
  const allowed = [
    "const s = Math.floor(x); // Math.sin is not used",
    "/* Math.sqrt */ const s = Math.round(x);",
    "const s = Math.min(Math.max(x, 0), Math.PI) * Math.SQRT1_2 + Math.imul(a, b);",
  ];
  for (const source of allowed)
    assert.deepEqual(mathProblems(stripComments(source)), [], JSON.stringify(source));
});
