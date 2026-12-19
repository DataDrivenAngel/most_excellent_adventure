import assert from "node:assert/strict";
import test from "node:test";
import { WIND } from "../src/aero.js";
import { example, lookout } from "../src/hull.js";
import { mooringButton, mooringPrompt } from "../src/moor-prompt.js";
import { starter } from "../src/parts.js";
import { createState, install, moor, mooringCheck, step, toggleHelm, unmoor } from "../src/sim.js";
import { docks } from "../src/terrain.js";
import { Vector3 } from "../vendor/three.core.min.js";
import {
  expected,
  gapTo,
  hullCircles,
  MAX_RISE,
  MAX_SPEED,
  SHORE_REACH,
  shorePoints,
} from "./.helpers/shore-oracle.js";

// Mooring as a player meets it, through createState, step and the public
// actions only. The documented limits: inside a dock's berth, within its
// radius horizontally, within 4 m of its height and at most 3 m/s; outside
// every berth, beside an island (the origin over no top), a shore within 6 m
// of the hull, with the same rise (from the ground at the tie point) and speed
// limits. Every limit is inclusive and checked in that order. The rule is
// rebuilt in .helpers/shore-oracle.js. Fixed inputs only.

const HULLS = { starter, skiff: () => example(false), raft: () => example(true), lookout };

// As the game starts: ambient wind, berthed at the home dock, player ashore.
function spawn(parts) {
  const s = createState();
  if (parts) install(s, parts, true);
  s.ship.wind.set(WIND.x, 0, WIND.z);
  assert.equal(moor(s), true, "fixture: spawn moors");
  return s;
}

function revive(json) {
  const s = JSON.parse(json);
  for (const o of [s.ship, s.player])
    for (const k of ["pos", "vel", "wind", "run"])
      if (o[k]) o[k] = new Vector3(o[k].x, o[k].y, o[k].z);
  return s;
}

test("on every preset, a new pilot casts off on the first thrust or lift tick and the ship leaves", () => {
  for (const [name, hull] of Object.entries(HULLS))
    for (const input of [{ thrust: 1 }, { thrust: -1 }, { lift: 1 }, { lift: -1 }]) {
      const s = spawn(hull());
      toggleHelm(s);
      const from = s.ship.pos.clone();
      step(s, input);
      assert.equal(s.ship.moored, null, `${name} ${JSON.stringify(input)}: cast off on tick 1`);
      for (let i = 0; i < 20; i++) step(s, input);
      assert.ok(s.ship.pos.distanceTo(from) > 0.05, `${name} ${JSON.stringify(input)}: moving`);
    }
});

test("on every preset, steering, a deadband command or nobody at the helm stays moored", () => {
  const cases = [];
  for (const [name, hull] of Object.entries(HULLS)) {
    cases.push([name, hull, true, { steer: 1 }], [name, hull, true, { steer: -1 }]);
    cases.push(
      [name, hull, true, { thrust: 0.05, lift: -0.05 }],
      [name, hull, false, { thrust: 1, lift: 1 }],
    );
  }
  for (const [name, hull, pilot, input] of cases) {
    const s = spawn(hull());
    if (pilot) toggleHelm(s);
    const at = s.ship.pos.clone();
    for (let i = 0; i < 600; i++) step(s, input);
    const what = `${name} ${pilot ? "pilot" : "nobody"} ${JSON.stringify(input)}`;
    assert.ok(s.ship.moored, `${what}: moored`);
    assert.equal(s.ship.pos.distanceTo(at), 0, `${what}: held the berth`);
    assert.equal(s.ship.trialRunning, false, `${what}: no trial`);
  }
});

// Poses the oracle cannot decide (a possible tie point on each side of a
// limit): at most this share of a grid.
const MAX_SKIPPED = 0.1;
// Every kind and reason the grids reach, so neither test can go quiet.
const ALL = [
  "dock:fast",
  "dock:height",
  "dock:ok",
  "null:far",
  "shore:fast",
  "shore:height",
  "shore:ok",
];

// Judges one pose against the oracle; returns the "kind:reason" it saw, or the
// oracle's skip when it could not decide.
function judge(s, at) {
  const before = JSON.stringify(s);
  const want = expected(s.ship);
  const check = mooringCheck(s);
  assert.equal(JSON.stringify(s), before, `${at}: the check reads only`);
  if (want.skip) return want;
  assert.deepEqual([check.kind, check.reason], [want.kind, want.reason], at);
  assert.equal(check.ok, check.reason === "ok", at);
  assert.equal(moor(s), check.ok, `${at}: moor agrees`);
  if (check.ok) {
    assert.equal(mooringCheck(s).reason, "moored", at);
    assert.equal(s.ship.moored.kind, check.kind, `${at}: moored at that kind`);
  } else assert.equal(JSON.stringify(s), before, `${at}: a refusal changes nothing`);
  return { saw: `${check.kind}:${check.reason}` };
}

function grid(t, poses) {
  const seen = new Set();
  const skips = {};
  for (const [s, at] of poses) {
    const { saw, skip } = judge(s, at);
    if (saw) seen.add(saw);
    else skips[skip] = (skips[skip] ?? 0) + 1;
  }
  const skipped = Object.values(skips).reduce((a, b) => a + b, 0);
  const why = `${skipped} of ${poses.length} poses skipped: ${JSON.stringify(skips)}`;
  t.diagnostic(why);
  assert.ok(skipped <= MAX_SKIPPED * poses.length, why);
  return seen;
}

function pose(x, y, z, speed) {
  const s = createState();
  s.ship.pos.set(x, y, z);
  s.ship.vel.set(0, speed * 0.6, -speed * 0.8);
  return s;
}

test("mooringCheck follows the documented limits around both docks and moor() does what it says", (t) => {
  const poses = [];
  for (const d of docks)
    for (let dx = -2 * d.r; dx <= 2 * d.r; dx += d.r / 2)
      for (let dz = -2 * d.r; dz <= 2 * d.r; dz += d.r / 2)
        for (const dy of [-6, -MAX_RISE - 1e-4, -MAX_RISE, 0, MAX_RISE, MAX_RISE + 1e-4])
          for (const speed of [0, MAX_SPEED, MAX_SPEED + 1e-4])
            poses.push([pose(d.x + dx, d.y + dy, d.z + dz, speed), `${dx},${dy},${dz} @${speed}`]);
  assert.deepEqual([...grid(t, poses)].sort(), ALL);
});

// m: gaps from the hull to a rim segment's middle, on both sides of the reach.
const GAPS = [0.5, 3, SHORE_REACH - 0.25, SHORE_REACH + 0.25, SHORE_REACH + 3];
// m: rises from the ground inland of that middle, on both sides of the limit.
const RISES = [-6, -MAX_RISE - 0.25, -MAX_RISE + 0.25, 0, MAX_RISE - 0.25, MAX_RISE + 0.25, 6];

// How far out along `normal` from a rim point the starter's origin must sit
// for its hull to lie `gap` from that point: the gap grows as the ship moves out.
function offsetFor(normal, gap) {
  const { ship } = createState();
  const local = hullCircles(ship).map((c) => ({ ...c, x: c.x - ship.pos.x, z: c.z - ship.pos.z }));
  let lo = 0;
  let hi = 60;
  for (let i = 0; i < 80; i++) {
    const t = (lo + hi) / 2;
    if (gapTo(local, -normal.x * t, -normal.z * t) < gap) lo = t;
    else hi = t;
  }
  return (lo + hi) / 2;
}

test("off the middle of rim segments the shore's reach, rise and speed limits hold", (t) => {
  const poses = [];
  for (const { island, segment, mid, normal, ground } of shorePoints(4)) {
    assert.notEqual(ground, null, `fixture: ground inland of island ${island} segment ${segment}`);
    for (const gap of GAPS) {
      const out = offsetFor(normal, gap);
      const x = mid.x + normal.x * out;
      const z = mid.z + normal.z * out;
      for (const rise of RISES)
        for (const speed of gap === 3 ? [0, MAX_SPEED, MAX_SPEED + 1e-4] : [0])
          poses.push([
            pose(x, ground + rise, z, speed),
            `island ${island} segment ${segment} gap ${gap} rise ${rise} @${speed}`,
          ]);
    }
  }
  const seen = grid(t, poses);
  for (const want of ["null:far", "shore:fast", "shore:height", "shore:ok"])
    assert.ok(seen.has(want), want);
});

// What pressing G, or throttle now, or throttle after one neutral tick would do.
function outcomes(s) {
  const g = revive(JSON.stringify(s));
  if (g.ship.moored) unmoor(g);
  else moor(g);
  const now = revive(JSON.stringify(s));
  step(now, { thrust: 1 });
  const later = revive(JSON.stringify(s));
  step(later, {});
  step(later, { thrust: 1 });
  const moored = !!s.ship.moored;
  return {
    gMoors: !!g.ship.moored,
    throttleNow: moored && !now.ship.moored,
    throttleLater: moored && !later.ship.moored,
  };
}

// Every line the grid below must reach, so no assertion on a line goes quiet.
const PROMPT_LINES = [
  "G · Moor",
  "Moor",
  "G · Moor at the shore",
  "Moor at the shore",
  "G · Cast off",
  "G · Cast off (or throttle up)",
  "Throttle up to cast off",
  "Let go, then throttle up to cast off",
  "Too fast to moor · S brakes",
  "Too fast to moor · pull back to brake",
  "Too high to moor",
  "Too low to moor",
  "Closer to moor",
];

// A pose off dock d with the helm taken or not, free, moored with the keys let
// go ("armed") or moored with lift held ("held"); null where it cannot moor.
function promptPose(d, dx, dy, speed, pilot, berth) {
  const s = createState();
  s.ship.pos.set(d.x + dx, d.y + dy, d.z);
  s.ship.vel.set(0, 0, speed);
  if (pilot) toggleHelm(s);
  if (berth === "free") return s;
  if (!moor(s)) return null;
  step(s, berth === "armed" ? {} : { lift: 1 });
  return s.ship.moored ? s : null;
}

// The moor and cast-off lines against the check and what G or throttle would do.
function assertMoorLine(s, check, o, text, at) {
  if (/^(G · )?Moor$/.test(text)) assert.equal(check.kind, "dock", at);
  if (/^(G · )?Moor at the shore$/.test(text)) assert.equal(check.kind, "shore", at);
  if (/^(G · )?Moor( at the shore)?$/.test(text)) assert.ok(o.gMoors && !s.ship.moored, at);
  if (text === "G · Cast off") assert.ok(s.ship.moored && !o.gMoors && !o.throttleNow, at);
  if (/^(G · Cast off \(or throttle up\)|Throttle up to cast off)$/.test(text))
    assert.ok(!o.gMoors && o.throttleNow, at);
  if (text === "Let go, then throttle up to cast off")
    assert.ok(!o.throttleNow && o.throttleLater, at);
}

// The lines that explain a refused moor, against the check's reason.
function assertRefusalLine(check, o, text, at) {
  if (/^Too (fast|high|low) to moor\b|^Closer to moor$/.test(text)) assert.ok(!o.gMoors, at);
  if (text === "Too high to moor") assert.ok(check.reason === "height" && check.rise > 0, at);
  if (text === "Too low to moor") assert.ok(check.reason === "height" && check.rise < 0, at);
  if (/^Too fast to moor\b/.test(text)) assert.equal(check.reason, "fast", at);
  if (text === "Closer to moor") assert.equal(check.reason, "far", at);
}

test("every prompt line and button label is true of what G or throttle would do that tick", () => {
  const lines = new Set();
  for (const d of docks)
    for (let dx = -4 * d.r; dx <= 4 * d.r; dx += d.r / 2)
      for (const dy of [-6, 0, 6])
        for (const speed of [0, MAX_SPEED + 1])
          for (const pilot of [true, false])
            for (const berth of ["free", "armed", "held"]) {
              const s = promptPose(d, dx, dy, speed, pilot, berth);
              if (!s) continue;
              const check = mooringCheck(s);
              const o = outcomes(s);
              for (const touch of [false, true]) {
                const line = mooringPrompt(s, check, touch);
                const button = mooringButton(s, check);
                lines.add(line);
                const at = `${dx},${dy} @${speed} ${pilot ? "pilot" : "nobody"} ${berth} ${touch ? "touch" : "keys"}: "${line}"`;
                if (!pilot) assert.deepEqual([line, button], [null, null], at);
                assertMoorLine(s, check, o, line ?? "", at);
                assertRefusalLine(check, o, line ?? "", at);
                if (button === "Moor") assert.ok(o.gMoors, at);
                if (button === "Cast off") assert.ok(s.ship.moored && !o.gMoors, at);
              }
            }
  for (const line of PROMPT_LINES) assert.ok(lines.has(line), `fixture: reaches "${line}"`);
});
