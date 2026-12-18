import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import test from "node:test";
import { dockPost, POST_FOOT, postFoot } from "../src/mooring-layout.js";
import { dockLanding, docks, groundAt } from "../src/terrain.js";
import {
  AUTHORED,
  cellIslands,
  DECK_HIGH,
  DECK_LOW,
  FOOTPRINT,
  islandsNear,
  MAX_CELL,
  MAX_RADIUS,
  MIN_RADIUS,
  PHASE_STEP,
  RISE_HIGH,
  RISE_LOW,
} from "../src/worldgen.js";
import {
  islandShape,
  RINGS,
  SECTORS,
  SINE,
  shapeCeilingAt,
  shapeGroundAt,
  shapeTriangles,
} from "../src/worldshape.js";

// Roadmap sec 12: generated islands need ground that every engine builds bit
// for bit, so a browser and a server agree. worldshape.js builds the body of a
// generated island from its descriptor with a literal sine table instead of
// Math.sin, and answers ground and ceiling queries with an inclusive edge rule.
// See plans/world-generation.md, section 11.

const SEEDS = [1, 7, 20261217, 4000000000, 0xffffffff];
// Steepest top facet the player is meant to walk on, in degrees. The sim
// snaps a walker to any slope; 40 degrees stays under the authored islands'
// steepest facet (49 degrees) and the common 45-degree game default.
const MAX_TOP_SLOPE = 40;
// Rounding (m) allowed on the 1.26 outline bound. It grows with the distance
// from the origin: at the world edge a coordinate's last bit is 1.5e-8 m. The
// generator's cell margin keeps 0.5 m of slack for it.
const ROUNDING = 1e-6;
const roundTrip = (value) => JSON.parse(JSON.stringify(value));
const extreme = (r, y, steps) => ({
  id: `test:${r}:${steps}`,
  x: 300.5,
  y,
  z: -200.25,
  r,
  phase: PHASE_STEP * steps,
});
// The widest and narrowest islands at the band edges; phase step 28 puts the
// outline's maximum 1.26 r exactly on a vertex.
const EXTREMES = [
  extreme(MIN_RADIUS, DECK_LOW + RISE_LOW * MIN_RADIUS, 28),
  extreme(MIN_RADIUS, DECK_HIGH - RISE_HIGH * MIN_RADIUS, 1),
  extreme(MAX_RADIUS, DECK_LOW + RISE_LOW * MAX_RADIUS, 28),
  extreme(MAX_RADIUS, DECK_HIGH - RISE_HIGH * MAX_RADIUS, 31),
];

// The first `perSeed` generated islands of each seed, scanning cells row by row.
function generated(perSeed) {
  const found = [];
  for (const seed of SEEDS) {
    let taken = 0;
    for (let cz = -20; cz < 20 && taken < perSeed; cz++)
      for (let cx = -20; cx < 20 && taken < perSeed; cx++)
        for (const island of cellIslands(seed, cx, cz)) {
          if (island.authored) continue;
          found.push(island);
          taken++;
        }
  }
  return found;
}
const MANY = [...EXTREMES, ...generated(300)];
// Islands in the four corner blocks of the world, where coordinates are about
// 1e8 m and rounding is largest.
const FAR = SEEDS.flatMap((seed) => {
  const found = [];
  for (const z0 of [-MAX_CELL, MAX_CELL - 4])
    for (const x0 of [-MAX_CELL, MAX_CELL - 4])
      for (let cz = z0; cz < z0 + 4; cz++)
        for (let cx = x0; cx < x0 + 4; cx++) found.push(...cellIslands(seed, cx, cz));
  return found;
});

function normal([a, b, c]) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}

// Signed volume of a closed triangle mesh about an origin.
function volume(faces, [ox, oy, oz]) {
  let sum = 0;
  for (const [a, b, c] of faces) {
    const [ax, ay, az] = [a[0] - ox, a[1] - oy, a[2] - oz];
    const [bx, by, bz] = [b[0] - ox, b[1] - oy, b[2] - oz];
    const [cx, cy, cz] = [c[0] - ox, c[1] - oy, c[2] - oz];
    sum += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return sum / 6;
}

test("the sine table matches Math.sin and its symmetries exactly", () => {
  assert.equal(SINE.length, SECTORS);
  assert.ok(Object.isFrozen(SINE));
  SINE.forEach((value, n) => {
    assert.ok(Math.abs(value - Math.sin((n * Math.PI) / 16)) < 1e-15, `sin(${n} PI / 16)`);
    assert.equal(SINE[(n + 16) % 32], 0 - value);
    if (n <= 16) assert.equal(SINE[(16 - n) % 32], value);
  });
  assert.deepEqual([SINE[0], SINE[8], SINE[16], SINE[24]], [0, 1, 0, -1]);
});

test("a shape is plain data that survives JSON and repeats exactly", () => {
  for (const d of MANY.slice(0, 40)) {
    const shape = islandShape(d);
    assert.notEqual(shape, null, d.id);
    assert.deepEqual(roundTrip(shape), shape);
    assert.deepEqual(islandShape(roundTrip(d)), shape);
    assert.equal(JSON.stringify(islandShape(d)), JSON.stringify(shape));
    assert.deepEqual(Object.keys(shape), ["id", "x", "y", "z", "r", "rings", "lip", "base", "tip"]);
    assert.equal(shape.rings.length, RINGS);
    for (const points of [...shape.rings, shape.lip, shape.base]) {
      assert.equal(points.length, SECTORS);
      for (const p of points) assert.ok(p.length === 3 && p.every(Number.isFinite));
    }
    assert.ok(shape.tip.length === 3 && shape.tip.every(Number.isFinite));
  }
});

test("pinned shapes: a change to the shape must be deliberate", () => {
  // Golden values. A change here moves the ground of every generated island in
  // every saved world: update them only on purpose, and say so.
  const digest = (d) =>
    createHash("sha256")
      .update(JSON.stringify(islandShape(d)))
      .digest("hex");
  const [first] = cellIslands(20261217, 1, 0);
  assert.equal(digest(first), "73f2da7007d248af355572801b86d369f577383f24964ea8728b83fffb838fc6");
  assert.equal(
    digest(EXTREMES[2]),
    "17aa3105bd40b8f43b408ee32f72b0060bf4fbaef437d7901853c5a2822104c5",
  );
  const shape = islandShape(first);
  assert.deepEqual(shape.rings[0][0], [126.79066286212935, 7.0935799595068625, 72.03766116461595]);
  assert.deepEqual(shape.base[5], [129.65775672806075, 2.0692564777522735, 79.50555511623408]);
});

test("two fresh processes build the same bytes", () => {
  const url = new URL("../src/worldshape.js", import.meta.url).href;
  const descriptors = JSON.stringify(MANY.slice(0, 20));
  const script = `import { islandShape } from ${JSON.stringify(url)};
    process.stdout.write(JSON.stringify(${descriptors}.map(islandShape)));`;
  const run = () => {
    const out = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      encoding: "utf8",
    });
    assert.equal(out.status, 0, out.stderr);
    return out.stdout;
  };
  const here = JSON.stringify(MANY.slice(0, 20).map(islandShape));
  assert.equal(run(), here);
  assert.equal(run(), here);
});

test("the outline follows island()'s three- and seven-lobe formula", () => {
  for (const d of MANY.slice(0, 60)) {
    const shape = islandShape(d);
    shape.rings.forEach((ring, j) => {
      const t = (j + 1) / RINGS;
      ring.forEach(([px, , pz], i) => {
        const a = (i * 2 * Math.PI) / SECTORS;
        const radius =
          d.r * t * (1 + 0.17 * Math.sin(3 * a + d.phase) + 0.09 * Math.cos(7 * a - d.phase));
        assert.ok(Math.abs(px - (d.x + radius * Math.cos(a))) < 1e-9, `${d.id} ring ${j} x`);
        assert.ok(Math.abs(pz - (d.z + radius * Math.sin(a))) < 1e-9, `${d.id} ring ${j} z`);
      });
    });
  }
});

test("the cliffs keep island()'s proportions", () => {
  for (const d of MANY) {
    const { rings, lip, base, tip, x, y, z, r } = islandShape(d);
    const rim = rings[RINGS - 1];
    for (let i = 0; i < SECTORS; i++) {
      assert.deepEqual(lip[i], [rim[i][0], rim[i][1] - 0.46, rim[i][2]]);
      assert.ok(Math.abs(base[i][0] - (x + (rim[i][0] - x) * 0.84)) < 1e-9);
      assert.ok(Math.abs(base[i][2] - (z + (rim[i][2] - z) * 0.84)) < 1e-9);
      const depth = (y - base[i][1]) / r;
      assert.ok(depth >= 0.43 - 1e-12 && depth <= 0.67 + 1e-12, `${d.id} base ${i}`);
      assert.ok(base[i][1] < lip[i][1], `${d.id} base above lip ${i}`);
    }
    assert.deepEqual(tip, [x, y - 1.24 * r, z]);
  }
});

test("every vertex stays inside the generator's footprint and height bands", () => {
  assert.ok(FAR.length > 200 && FAR.every((d) => Math.abs(d.x) > 1e8 && Math.abs(d.z) > 1e8));
  for (const d of [...MANY, ...FAR]) {
    const shape = islandShape(d);
    const points = [...shape.rings.flat(), ...shape.lip, ...shape.base, shape.tip];
    for (const [px, , pz] of points) {
      const dx = px - d.x;
      const dz = pz - d.z;
      assert.ok(Math.sqrt(dx * dx + dz * dz) <= FOOTPRINT * d.r + ROUNDING, `${d.id} footprint`);
    }
    for (const [, py] of shape.rings.flat()) {
      assert.ok(py >= d.y - RISE_LOW * d.r && py <= d.y + RISE_HIGH * d.r, `${d.id} top ${py}`);
      assert.ok(py >= DECK_LOW && py <= DECK_HIGH, `${d.id} top outside the deck band`);
    }
  }
});

test(`no top facet is steeper than ${MAX_TOP_SLOPE} degrees`, () => {
  let steepest = 0;
  for (const d of MANY) {
    const faces = shapeTriangles(islandShape(d));
    for (let i = 0; i < SECTORS; i++)
      for (let f = 0; f < 1 + 2 * (RINGS - 1); f++) {
        const [nx, ny, nz] = normal(faces[i * 16 + f]);
        assert.ok(ny > 0, `${d.id} top facet faces down`);
        steepest = Math.max(
          steepest,
          (Math.atan2(Math.sqrt(nx * nx + nz * nz), ny) * 180) / Math.PI,
        );
      }
  }
  assert.ok(steepest <= MAX_TOP_SLOPE, `steepest ${steepest}`);
});

test("the body is closed and wound outward", () => {
  for (const d of MANY.slice(0, 80)) {
    const shape = islandShape(d);
    const faces = shapeTriangles(shape);
    assert.equal(faces.length, SECTORS * 16);
    const key = (p) => p.join(",");
    const points = new Set(
      [[d.x, d.y, d.z], ...shape.rings.flat(), ...shape.lip, ...shape.base, shape.tip].map(key),
    );
    assert.equal(points.size, 2 + SECTORS * (RINGS + 2), `${d.id} repeats a vertex`);
    const directed = new Map();
    for (const face of faces)
      for (let e = 0; e < 3; e++) {
        const id = `${key(face[e])}|${key(face[(e + 1) % 3])}`;
        directed.set(id, (directed.get(id) ?? 0) + 1);
      }
    for (const [id, count] of directed) {
      const [from, to] = id.split("|");
      assert.equal(count, 1, `${d.id} edge used twice the same way`);
      assert.equal(directed.get(`${to}|${from}`), 1, `${d.id} open edge`);
    }
    const inside = volume(faces, [d.x, d.y, d.z]);
    const far = volume(faces, [d.x + 1000, d.y - 500, d.z + 250]);
    assert.ok(inside > 0, `${d.id} wound inward`);
    assert.ok(Math.abs(inside - far) < 1e-9 * inside * 1000, `${d.id} not closed`);
    // The same faces after JSON give the same volume.
    assert.equal(volume(shapeTriangles(roundTrip(shape)), [d.x, d.y, d.z]), inside);
  }
});

// Brute force over every top or underside face of the shape.
function bruteHeight(shape, x, z, top) {
  const faces = shapeTriangles(shape).filter((_, n) => (top ? n % 16 < 11 : n % 16 >= 13));
  const hits = [];
  for (const [a, b, c] of faces) {
    const area = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
    const w = [
      (c[0] - b[0]) * (z - b[2]) - (c[2] - b[2]) * (x - b[0]),
      (a[0] - c[0]) * (z - c[2]) - (a[2] - c[2]) * (x - c[0]),
      (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0]),
    ].map((v) => v / area);
    if (w.every((v) => v >= -1e-9)) hits.push(w[0] * a[1] + w[1] * b[1] + w[2] * c[1]);
  }
  return hits;
}

test("ground and ceiling agree with a brute-force scan of the faces", () => {
  for (const d of [...EXTREMES, ...generated(4)]) {
    const shape = islandShape(d);
    const span = 1.3 * d.r;
    for (let gx = -span; gx <= span; gx += span / 23)
      for (let gz = -span; gz <= span; gz += span / 19) {
        const x = d.x + gx;
        const z = d.z + gz;
        for (const [query, top] of [
          [shapeGroundAt, true],
          [shapeCeilingAt, false],
        ]) {
          const got = query(shape, x, z);
          const hits = bruteHeight(shape, x, z, top);
          if (got === null) assert.equal(hits.length, 0, `${d.id} missed ${gx}, ${gz}`);
          else {
            assert.ok(Number.isFinite(got));
            assert.ok(
              hits.some((h) => Math.abs(h - got) < 1e-9),
              `${d.id} wrong height`,
            );
          }
        }
        const ground = shapeGroundAt(shape, x, z);
        const ceiling = shapeCeilingAt(shape, x, z);
        assert.equal(ground === null, ceiling === null, `${d.id} top and underside differ`);
        if (ground !== null) assert.ok(ceiling < ground);
      }
  }
});

test("no point on a seam ray, a vertex or the centre falls through", () => {
  for (const d of [EXTREMES[0], EXTREMES[2], generated(1)[0]]) {
    const shape = islandShape(d);
    const rim = shape.rings[RINGS - 1];
    for (const query of [shapeGroundAt, shapeCeilingAt]) {
      assert.notEqual(query(shape, d.x, d.z), null, `${d.id} centre`);
      for (let i = 0; i < SECTORS; i++) {
        const c = SINE[(i + 8) % 32];
        const s = SINE[i];
        const dx = rim[i][0] - d.x;
        const dz = rim[i][2] - d.z;
        const length = Math.sqrt(dx * dx + dz * dz) - 1e-6;
        for (let mm = 0; mm / 1000 <= length; mm++) {
          const at = mm / 1000;
          assert.notEqual(
            query(shape, d.x + at * c, d.z + at * s),
            null,
            `${d.id} ray ${i} at ${at}`,
          );
        }
      }
      for (const [px, , pz] of [...shape.rings.flat(), ...shape.lip, ...shape.base])
        assert.notEqual(query(shape, px, pz), null, `${d.id} vertex`);
    }
  }
});

test("the rim edge is inclusive and nothing outside it counts as ground", () => {
  for (const d of [...EXTREMES, ...generated(3)]) {
    const shape = islandShape(d);
    const rim = shape.rings[RINGS - 1];
    for (let i = 0; i < SECTORS; i++) {
      const a = rim[i];
      const b = rim[(i + 1) % SECTORS];
      for (let step = 0; step <= 20; step++) {
        const s = step / 20;
        const px = a[0] + s * (b[0] - a[0]);
        const pz = a[2] + s * (b[2] - a[2]);
        for (const [nudge, solid] of [
          [-1e-9, true],
          [1e-6, false],
        ]) {
          const x = px + nudge * (px - d.x);
          const z = pz + nudge * (pz - d.z);
          for (const query of [shapeGroundAt, shapeCeilingAt])
            assert.equal(query(shape, x, z) !== null, solid, `${d.id} rim ${i} at ${s}`);
        }
      }
    }
  }
});

test("malformed descriptors give null and never throw", () => {
  const good = cellIslands(7, 3, 3)[0] ?? cellIslands(7, 4, 3)[0];
  const junk = [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    "7",
    null,
    undefined,
    {},
    [],
  ];
  for (const bad of [...junk, 7, "cell:1:1", [good]]) assert.equal(islandShape(bad), null);
  const variants = [
    { id: 7 },
    { id: undefined },
    { x: 2 ** 32 * 96 },
    { z: -(2 ** 32) * 96 },
    { y: DECK_HIGH + 1 },
    { y: DECK_LOW - 1 },
    { r: MIN_RADIUS - 0.01 },
    { r: MAX_RADIUS + 0.01 },
    { phase: 0 },
    { phase: 1 },
    { phase: PHASE_STEP * 32 },
    { phase: PHASE_STEP * 0.5 },
    { phase: -PHASE_STEP },
  ];
  for (const field of ["x", "y", "z", "r", "phase"])
    for (const value of junk) variants.push({ [field]: value });
  for (const change of variants)
    assert.equal(islandShape({ ...good, ...change }), null, JSON.stringify(change));
  for (const field of ["id", "x", "y", "z", "r", "phase"]) {
    const missing = { ...good };
    delete missing[field];
    assert.equal(islandShape(missing), null, `missing ${field}`);
  }
  // The authored islands keep island() in terrain.js and are not generated.
  for (const authored of AUTHORED) assert.equal(islandShape(authored), null);
  assert.notEqual(islandShape(good), null);
});

test("bad shapes or positions give null, never a throw or NaN", () => {
  const shape = islandShape(EXTREMES[3]);
  const junk = [Number.NaN, Number.POSITIVE_INFINITY, "7", null, undefined, {}];
  for (const query of [shapeGroundAt, shapeCeilingAt]) {
    for (const bad of [
      ...junk,
      [],
      { rings: [] },
      { ...shape, rings: null },
      { ...shape, r: Number.NaN },
    ])
      assert.equal(query(bad, shape.x, shape.z), null);
    for (const v of junk) {
      assert.equal(query(shape, v, shape.z), null);
      assert.equal(query(shape, shape.x, v), null);
    }
    assert.equal(query(shape, shape.x + 2 * shape.r, shape.z), null);
    for (let k = 0; k < 2000; k++) {
      const x = shape.x + ((k * 7919) % 101) * 0.6 - 30;
      const z = shape.z + ((k * 104729) % 97) * 0.6 - 29;
      const height = query(shape, x, z);
      assert.ok(height === null || Number.isFinite(height));
    }
  }
});

test("the docks keep their landings and a generated top has room for one", () => {
  // dockLanding in terrain.js needs 1.5 m of island top all around the spot.
  const clearance = 1.5;
  for (const dock of docks) {
    const landing = dockLanding(dock);
    assert.notEqual(landing, null);
    for (const seed of SEEDS) {
      const near = islandsNear(seed, landing.x, landing.z, clearance);
      assert.ok(near.length > 0 && near.every((i) => i.id.startsWith("home:")));
    }
  }
  for (const d of MANY) {
    const shape = islandShape(d);
    assert.notEqual(shapeGroundAt(shape, d.x, d.z), null);
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const x = d.x + clearance * Math.cos(a);
      const z = d.z + clearance * Math.sin(a);
      assert.notEqual(shapeGroundAt(shape, x, z), null, `${d.id} has no landing room`);
    }
  }
});

// Values a save, a snapshot or a caller could hand over instead of a number,
// an array or a shape. None may make a query throw, run the caller's code or
// leak a non-finite number.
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
const label = (value) => {
  try {
    return String(value);
  } catch {
    return typeof value;
  }
};

// Every number anywhere inside a result is finite.
function assertFinite(value, where) {
  if (typeof value === "number") assert.ok(Number.isFinite(value), `${where}: ${value}`);
  else if (typeof value === "object" && value !== null)
    for (const [k, v] of Object.entries(value)) assertFinite(v, `${where}.${k}`);
}

// A copy of a valid shape with one field or one nested value replaced.
function broken(shape) {
  const copy = () => roundTrip(shape);
  const cases = [];
  for (const field of ["x", "y", "z", "r", "tip", "rings", "lip", "base"])
    for (const value of JUNK)
      cases.push([`${field} = ${label(value)}`, { ...copy(), [field]: value }]);
  const edit = (name, change) => {
    const s = copy();
    change(s);
    cases.push([name, s]);
  };
  edit("a short inner ring", (s) => s.rings[2].pop());
  edit("a missing ring", (s) => s.rings.pop());
  edit("a short lip", (s) => s.lip.pop());
  edit("a short base", (s) => s.base.pop());
  edit("a two-number tip", (s) => s.tip.pop());
  edit("a four-number vertex", (s) => s.rings[0][3].push(0));
  for (const value of JUNK) {
    edit(`ring vertex = ${label(value)}`, (s) => {
      s.rings[1][4] = value;
    });
    edit(`ring coordinate = ${label(value)}`, (s) => {
      s.rings[5][9][1] = value;
    });
    edit(`lip coordinate = ${label(value)}`, (s) => {
      s.lip[7][0] = value;
    });
    edit(`base vertex = ${label(value)}`, (s) => {
      s.base[30] = value;
    });
    edit(`tip coordinate = ${label(value)}`, (s) => {
      s.tip[1] = value;
    });
  }
  edit("a Proxy ring", (s) => {
    s.rings[3] = trapAll;
  });
  return cases;
}

test("the shape functions are total for any argument and any shape", () => {
  const descriptor = MANY[6];
  const shape = islandShape(descriptor);
  const queries = [shapeGroundAt, shapeCeilingAt];
  for (const value of JUNK) {
    assert.equal(islandShape(value), null, label(value));
    // Any string is a valid id, so "1" is junk only for the number fields.
    for (const field of ["id", "x", "y", "z", "r", "phase"])
      if (field !== "id" || typeof value !== "string")
        assert.equal(
          islandShape({ ...descriptor, [field]: value }),
          null,
          `${field} ${label(value)}`,
        );
    assert.deepEqual(shapeTriangles(value), [], label(value));
    for (const query of queries) {
      assert.equal(query(value, shape.x, shape.z), null, label(value));
      assert.equal(query(shape, value, shape.z), null, label(value));
      assert.equal(query(shape, shape.x, value), null, label(value));
    }
  }
  for (const [name, bad] of broken(shape)) {
    assert.deepEqual(shapeTriangles(bad), [], name);
    for (const query of queries)
      for (const [x, z] of [
        [shape.x, shape.z],
        [shape.x + 0.3 * shape.r, shape.z - 0.2 * shape.r],
      ])
        assert.equal(query(bad, x, z), null, name);
  }
  // Huge but finite numbers overflow inside the maths; the result is still
  // null or a finite height.
  const scale = (v) => (Array.isArray(v) ? v.map(scale) : typeof v === "number" ? v * 1e300 : v);
  const huge = scale(roundTrip(shape));
  huge.id = shape.id;
  for (const query of queries)
    for (const [x, z] of [
      [huge.x, huge.z],
      [huge.x * 0.999, huge.z],
      [0, 0],
    ]) {
      const height = query(huge, x, z);
      assert.ok(height === null || Number.isFinite(height), `huge ${height}`);
    }
  assertFinite(shapeTriangles(huge), "huge faces");
});

test("a descriptor or a shape is read once, so a getter cannot change it midway", () => {
  const descriptor = MANY[6];
  const expected = islandShape(descriptor);
  // Each getter answers with the real value the first time and NaN after.
  const fickle = (source, fields) => {
    const reads = {};
    const object = { ...source };
    for (const field of fields) {
      reads[field] = 0;
      Object.defineProperty(object, field, {
        enumerable: true,
        get: () => (reads[field]++ === 0 ? source[field] : Number.NaN),
      });
    }
    return { object, reads };
  };
  const fields = ["id", "x", "y", "z", "r", "phase"];
  const { object, reads } = fickle(descriptor, fields);
  assert.deepEqual(islandShape(object), expected);
  for (const field of fields) assert.equal(reads[field], 1, `${field} read ${reads[field]} times`);
  for (const query of [shapeGroundAt, shapeCeilingAt]) {
    const shape = fickle(expected, ["x", "y", "z", "r", "rings", "lip", "base", "tip"]);
    const height = query(shape.object, expected.x, expected.z);
    assert.equal(height, query(expected, expected.x, expected.z));
    for (const [field, count] of Object.entries(shape.reads))
      assert.ok(count <= 1, `${field} read ${count} times`);
  }
  const shape = fickle(expected, ["x", "y", "z", "r", "rings", "lip", "base", "tip"]);
  const faces = shapeTriangles(shape.object);
  assert.deepEqual(faces, shapeTriangles(expected));
  assertFinite(faces, "faces");
});

test("every dock keeps a post on its own island's ground in every seeded world", () => {
  for (let i = 0; i < docks.length; i++) {
    const post = dockPost(i);
    assert.notEqual(post, null, `dock ${i} has no post`);
    const ground = groundAt(post.x, post.z);
    assert.ok(Number.isFinite(ground) && post.y <= ground && post.y > ground - 0.1, `dock ${i}`);
    for (const seed of SEEDS) {
      // The ground under the post comes from the authored island only: no
      // generated footprint reaches it, so routing ground by cell keeps it.
      const near = islandsNear(seed, post.x, post.z, 1);
      const ids = near.map((island) => island.id);
      assert.deepEqual(ids, [`home:${docks[i].island}`], `dock ${i} seed ${seed}`);
    }
  }
});

test("a generated rim has room for a post on every segment", () => {
  // The rule postFor uses on an authored island, applied to the shape's rim:
  // a point a quarter to three quarters along a rim segment, moved 1 m toward
  // the centre, must have ground under the whole foot.
  for (const d of MANY) {
    const shape = islandShape(d);
    const rim = shape.rings[RINGS - 1];
    const ground = (x, z) => shapeGroundAt(shape, x, z);
    for (let i = 0; i < SECTORS; i++) {
      const a = rim[i];
      const b = rim[(i + 1) % SECTORS];
      for (const t of [0.25, 0.5, 0.75]) {
        const px = a[0] + t * (b[0] - a[0]);
        const pz = a[2] + t * (b[2] - a[2]);
        const inward = Math.sqrt((d.x - px) ** 2 + (d.z - pz) ** 2);
        const x = px + ((d.x - px) / inward) * 1;
        const z = pz + ((d.z - pz) / inward) * 1;
        const foot = postFoot(x, z, ground);
        assert.ok(foot !== null && foot <= ground(x, z), `${d.id} segment ${i} at ${t}`);
        for (let k = 0; k < 8; k++) {
          const angle = (k * Math.PI) / 4;
          const edge = ground(x + POST_FOOT * Math.cos(angle), z + POST_FOOT * Math.sin(angle));
          assert.ok(edge !== null && foot <= edge, `${d.id} segment ${i} foot edge ${k}`);
        }
      }
    }
  }
});
