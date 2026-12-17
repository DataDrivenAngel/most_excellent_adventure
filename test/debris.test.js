import assert from "node:assert/strict";
import test from "node:test";
import {
  DEBRIS_CAP,
  DEBRIS_GRAVITY,
  DEBRIS_KILL_Y,
  DEBRIS_LIFETIME,
  DEBRIS_TERMINAL,
  spawnDebris,
  stepDebris,
} from "../src/debris.js";
import { example } from "../src/hull.js";
import { createState, DT, install, step } from "../src/sim.js";
import { ceilingAt, groundAt, islands } from "../src/terrain.js";

const near = (a, b, eps, label = "") =>
  assert.ok(Math.abs(a - b) <= eps, `${label} ${a} vs ${b} (tolerance ${eps})`);
const holder = () => ({ debris: [], debrisNextId: 0 });
const still = { x: 0, y: 0, z: 0 };
// Open sky: clear of every island footprint for the whole fall.
const SKY = { x: 0, y: 10, z: -110 };

// Inside the rock: below an island top and above its underside.
function insideRock(b) {
  const ground = groundAt(b.x, b.z);
  const ceiling = ceilingAt(b.x, b.z);
  return ground !== null && ceiling !== null && b.y < ground && b.y > ceiling;
}

test("free fall matches the closed-form semi-implicit Euler result", () => {
  const ship = holder();
  const v0 = { x: 3, y: 2, z: -1.5 };
  const b = spawnDebris(ship, "tile", SKY, v0);
  stepDebris(ship, DT);
  // The first tick keeps the inherited horizontal velocity and adds one tick of gravity.
  assert.equal(b.vx, v0.x);
  assert.equal(b.vz, v0.z);
  near(b.vy, v0.y - DEBRIS_GRAVITY * DT, 1e-12, "vy after one tick");
  // n = 60 ticks (1 s) stays under the terminal speed (reached after 66 ticks).
  for (let i = 1; i < 60; i++) stepDebris(ship, DT);
  const n = 60;
  const drop = (DEBRIS_GRAVITY * DT * DT * n * (n + 1)) / 2;
  near(b.y, SKY.y + n * v0.y * DT - drop, 1e-9, "y_n");
  near(b.x, SKY.x + n * v0.x * DT, 1e-9, "x_n");
  near(b.z, SKY.z + n * v0.z * DT, 1e-9, "z_n");
  // Against the continuous parabola the discrete step is off by g * dt * t / 2.
  const t = n * DT;
  const continuous = SKY.y + v0.y * t - (DEBRIS_GRAVITY * t * t) / 2;
  near(b.y, continuous, (DEBRIS_GRAVITY * DT * t) / 2 + 1e-9, "continuous y");
  assert.equal(b.age, n);
});

test("the fall speed is clamped at the terminal speed", () => {
  const ship = holder();
  const b = spawnDebris(ship, "tile", SKY, still);
  for (let i = 0; i < 90; i++) stepDebris(ship, DT);
  assert.equal(b.vy, -DEBRIS_TERMINAL);
  const y = b.y;
  stepDebris(ship, DT);
  near(b.y, y - DEBRIS_TERMINAL * DT, 1e-12, "terminal step");
});

test("a body over open sky falls to the kill plane and is removed that tick", () => {
  assert.equal(groundAt(SKY.x, SKY.z), null);
  const ship = holder();
  const b = spawnDebris(ship, "tile", SKY, still);
  let ticks = 0;
  while (ship.debris.length > 0) {
    assert.ok(b.y >= DEBRIS_KILL_Y, `still listed below the kill plane at ${b.y}`);
    stepDebris(ship, DT);
    ticks++;
    assert.ok(ticks < DEBRIS_LIFETIME, "removed by the kill plane, not the lifetime");
  }
  assert.ok(b.y < DEBRIS_KILL_Y);
  // 66 ticks reach the terminal speed, then the rest of the 50 m drop at 24 m/s.
  let y = SKY.y;
  let vy = 0;
  let expected = 0;
  while (y >= DEBRIS_KILL_Y) {
    vy = Math.max(-DEBRIS_TERMINAL, vy - DEBRIS_GRAVITY * DT);
    y += vy * DT;
    expected++;
  }
  assert.equal(ticks, expected);
});

test("the kill plane sits below every island, so no landing is cut short", () => {
  let lowest = Number.POSITIVE_INFINITY;
  for (const land of islands)
    for (const poly of land.cliffs.flat()) for (const v of poly) lowest = Math.min(lowest, v.y);
  assert.ok(DEBRIS_KILL_Y < lowest - 5, `${DEBRIS_KILL_Y} vs lowest rock ${lowest}`);
});

test("debris dropped over an island comes to rest on the surface and stays", () => {
  const land = islands[3]; // a hilly island
  const x = land.x + 4;
  const z = land.z - 3;
  const ground = groundAt(x, z);
  assert.notEqual(ground, null);
  const ship = holder();
  const b = spawnDebris(ship, "keel", { x, y: ground + 15, z }, { x: 0.5, y: 1, z: -0.4 });
  let ticks = 0;
  while (!b.resting) {
    stepDebris(ship, DT);
    assert.ok(++ticks < 200, "landed within 200 ticks");
  }
  assert.equal(b.y, groundAt(b.x, b.z));
  assert.deepEqual([b.vx, b.vy, b.vz], [0, 0, 0]);
  const rest = { ...b };
  for (let i = 0; i < 600; i++) stepDebris(ship, DT);
  assert.deepEqual({ ...b, age: rest.age }, rest);
  assert.equal(ship.debris[0], b);
});

test("a body lives exactly DEBRIS_LIFETIME ticks, resting or not", () => {
  const ship = holder();
  const land = islands[0]; // a flat island
  spawnDebris(ship, "tile", { x: land.x, y: land.y + 2, z: land.z }, still);
  for (let i = 0; i < DEBRIS_LIFETIME - 1; i++) stepDebris(ship, DT);
  assert.equal(ship.debris.length, 1);
  assert.equal(ship.debris[0].resting, true);
  assert.equal(ship.debris[0].age, DEBRIS_LIFETIME - 1);
  stepDebris(ship, DT);
  assert.equal(ship.debris.length, 0);
});

test("a fast body cannot tunnel through an island top between ticks", () => {
  // A grid of drops at terminal speed over the largest island: every column
  // with ground must catch its body exactly on the surface.
  const land = islands[1];
  let landed = 0;
  for (let i = -4; i <= 4; i++)
    for (let j = -4; j <= 4; j++) {
      const x = land.x + i * 5;
      const z = land.z + j * 5;
      const ground = groundAt(x, z);
      if (ground === null) continue;
      const ship = holder();
      const b = spawnDebris(ship, "tile", { x, y: ground + 0.05, z }, { x: 0, y: -1000, z: 0 });
      stepDebris(ship, DT);
      assert.equal(b.resting, true, `tunneled at ${x}, ${z}`);
      assert.equal(b.y, ground);
      landed++;
    }
  assert.ok(landed > 30);
});

// Last x along +X from the island centre that still has ground under it.
function rimX(land) {
  let x = land.x;
  while (groundAt(x + 0.05, land.z) !== null) x += 0.05;
  return x;
}

test("a body hitting an island side drops down the cliff, never onto the top", () => {
  const land = islands[1];
  const edge = rimX(land);
  const top = groundAt(edge, land.z);
  const ship = holder();
  const b = spawnDebris(
    ship,
    "tile",
    { x: edge + 0.2, y: top - 0.3, z: land.z },
    { x: -20, y: 0, z: 0 },
  );
  let blocked = false;
  while (ship.debris.length > 0) {
    stepDebris(ship, DT);
    assert.equal(b.resting, false);
    assert.ok(!insideRock(b), `inside the rock at ${b.x}, ${b.y}`);
    const ground = groundAt(b.x, b.z);
    assert.ok(ground === null || b.y < ground, "reappeared on top");
    if (b.vx === 0) blocked = true;
  }
  assert.ok(blocked, "the side hit stopped the horizontal motion");
  assert.ok(b.y < DEBRIS_KILL_Y);
});

test("a body rising into an island underside stops there and falls away", () => {
  const land = islands[1];
  const ceiling = ceilingAt(land.x, land.z);
  const ship = holder();
  const start = { x: land.x, y: ceiling - 3, z: land.z };
  const b = spawnDebris(ship, "tile", start, { x: 0, y: 30, z: 0 });
  let peak = b.y;
  while (ship.debris.length > 0) {
    stepDebris(ship, DT);
    peak = Math.max(peak, b.y);
    assert.ok(!insideRock(b), `inside the rock at ${b.y}`);
  }
  assert.ok(peak <= ceiling, `rose to ${peak} past the underside ${ceiling}`);
  assert.ok(peak > ceiling - 1, "reached the underside");
  assert.equal(b.resting, false);
});

test("a body created inside rock drops out through the underside, never onto the top", () => {
  // A piece can break off while the hull is pressed into a cliff, so its start
  // point is inside the island. It must never rest there or pop onto the top.
  const land = islands[1];
  for (const [dx, rise, vy] of [
    [0, 0.2, 0],
    [5, 1, 3],
    [-8, 2, -2],
  ]) {
    const x = land.x + dx;
    const z = land.z;
    const start = { x, y: groundAt(x, z) - rise, z };
    const ship = holder();
    const b = spawnDebris(ship, "tile", start, { x: 1, y: vy, z: 0.5 });
    assert.ok(insideRock(b), "the test starts inside the rock");
    let ticks = 0;
    while (ship.debris.length > 0) {
      stepDebris(ship, DT);
      ticks++;
      assert.equal(b.resting, false, "rested inside or on the island");
      const ground = groundAt(b.x, b.z);
      assert.ok(ground === null || b.y < ground, `popped onto the top at ${b.y}`);
    }
    assert.ok(ticks < DEBRIS_LIFETIME, "fell out and hit the kill plane before the lifetime");
    assert.ok(b.y < DEBRIS_KILL_Y);
  }
});

test("the cap evicts the oldest bodies first", () => {
  const ship = holder();
  const extra = 10;
  for (let i = 0; i < DEBRIS_CAP + extra; i++)
    spawnDebris(ship, "tile", { x: i, y: 5, z: -110 }, still);
  assert.equal(ship.debris.length, DEBRIS_CAP);
  assert.deepEqual(
    ship.debris.map((b) => b.id),
    Array.from({ length: DEBRIS_CAP }, (_, i) => i + extra),
  );
  assert.equal(ship.debrisNextId, DEBRIS_CAP + extra);
});

test("a body with a non-finite launch value is not created", () => {
  const ship = holder();
  assert.equal(spawnDebris(ship, "tile", { x: Number.NaN, y: 0, z: 0 }, still), null);
  assert.equal(spawnDebris(ship, "tile", SKY, { x: 0, y: Number.POSITIVE_INFINITY, z: 0 }), null);
  assert.deepEqual(ship, holder());
});

test("a wide hull breaking more pieces than the cap keeps only the newest", () => {
  const s = createState();
  install(s, example(true), true);
  // Every placed piece but the root, helm and sail: 4 keels, 24 tiles, 4 beams
  // and 2 engines, all broken in the same tick.
  const broken = Object.keys(s.ship.parts).filter(
    (id) => id !== "hull" && !["helm", "sail"].includes(s.ship.parts[id].type),
  );
  for (const id of broken) s.ship.parts[id].health = 0;
  assert.equal(broken.length, 34);
  step(s);
  for (const id of broken) assert.equal(s.ship.parts[id], undefined, `${id} stayed fitted`);
  assert.equal(s.ship.debrisNextId, 34);
  assert.equal(s.ship.debris.length, DEBRIS_CAP);
  // The two oldest bodies (ids 0 and 1) were evicted; ids 2..33 remain in order.
  assert.deepEqual(
    s.ship.debris.map((b) => b.id),
    Array.from({ length: DEBRIS_CAP }, (_, i) => i + 34 - DEBRIS_CAP),
  );
});

// A repeatable run: a turning ship drifting in over a hilly island's rim sheds a
// piece every 15 ticks, so early bodies fall past the edge and later ones land.
function scenario(record) {
  const s = createState();
  install(s, example(true), true);
  const land = islands[3];
  s.ship.pos.set(land.x - land.r - 3, 9, land.z); // just off the west rim
  s.ship.altitude = 9;
  s.ship.vel.set(2, 0, 0.5);
  s.ship.turn = 0.4;
  const tiles = Object.keys(s.ship.parts)
    .filter((id) => s.ship.parts[id].type === "tile")
    .sort();
  for (let tick = 0; tick < 900; tick++) {
    const id = tiles[tick / 15];
    if (tick % 15 === 0 && id !== undefined) s.ship.parts[id].health = 0;
    step(s, {});
    record(s, tick);
  }
  return s;
}

test("two identical runs produce identical plain debris tick by tick", () => {
  const first = [];
  scenario((s) => first.push(JSON.stringify(s.ship.debris)));
  let rested = 0;
  let removed = 0;
  scenario((s, tick) => {
    assert.equal(JSON.stringify(s.ship.debris), first[tick], `diverged at tick ${tick}`);
    assert.deepEqual(JSON.parse(first[tick]), s.ship.debris);
    rested = Math.max(rested, s.ship.debris.filter((b) => b.resting).length);
    removed = s.ship.debrisNextId - s.ship.debris.length;
  });
  assert.ok(rested > 0, "some debris rests on the island");
  assert.ok(removed > 0, "some debris fell past the island and was removed");
});

test("debris never feeds back into the ship or the player", () => {
  const strip = (s) => JSON.stringify({ ...s, ship: { ...s.ship, debris: [], debrisNextId: 0 } });
  const withDebris = [];
  scenario((s) => withDebris.push(strip(s)));
  // Same run, but the debris list is thrown away every tick.
  scenario((s, tick) => {
    s.ship.debris.length = 0;
    assert.equal(strip(s), withDebris[tick], `ship or player differ at tick ${tick}`);
  });
});
