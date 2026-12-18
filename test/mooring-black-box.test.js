import assert from "node:assert/strict";
import test from "node:test";
import { WIND } from "../src/aero.js";
import { example, lookout } from "../src/hull.js";
import { mooringButton, mooringPrompt } from "../src/moor-prompt.js";
import { starter } from "../src/parts.js";
import { createState, install, moor, mooringCheck, step, toggleHelm, unmoor } from "../src/sim.js";
import { docks } from "../src/terrain.js";
import { Vector3 } from "../vendor/three.core.min.js";

// Mooring as a player meets it, through createState, step and the public
// actions only. The documented limits: within the dock radius horizontally,
// within 4 m of its height, at most 2 m/s, every limit inclusive, checked in
// that order. Fixed inputs only.

const MAX_RISE = 4;
const MAX_SPEED = 2;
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

function expectedReason(x, y, z, speed) {
  const d = [...docks].sort(
    (a, b) => Math.hypot(x - a.x, z - a.z) - Math.hypot(x - b.x, z - b.z),
  )[0];
  if (Math.hypot(x - d.x, z - d.z) > d.r) return "far";
  if (Math.abs(y - d.y) > MAX_RISE) return "height";
  return speed > MAX_SPEED ? "fast" : "ok";
}

test("mooringCheck follows the documented limits around both docks and moor() does what it says", () => {
  const seen = new Set();
  for (const d of docks)
    for (let dx = -2 * d.r; dx <= 2 * d.r; dx += d.r / 2)
      for (let dz = -2 * d.r; dz <= 2 * d.r; dz += d.r / 2)
        for (const dy of [-6, -MAX_RISE - 1e-4, -MAX_RISE, 0, MAX_RISE, MAX_RISE + 1e-4])
          for (const speed of [0, MAX_SPEED, MAX_SPEED + 1e-4]) {
            const s = createState();
            s.ship.pos.set(d.x + dx, d.y + dy, d.z + dz);
            s.ship.vel.set(0, speed * 0.6, -speed * 0.8);
            const before = JSON.stringify(s);
            const check = mooringCheck(s);
            const at = `${dx},${dy},${dz} @${speed}`;
            assert.equal(JSON.stringify(s), before, `${at}: the check reads only`);
            assert.equal(
              check.reason,
              expectedReason(d.x + dx, d.y + dy, d.z + dz, s.ship.vel.length()),
              at,
            );
            assert.equal(check.ok, check.reason === "ok", at);
            seen.add(check.reason);
            assert.equal(moor(s), check.ok, `${at}: moor agrees`);
            if (check.ok) assert.equal(mooringCheck(s).reason, "moored", at);
            else assert.equal(JSON.stringify(s), before, `${at}: a refusal changes nothing`);
          }
  assert.deepEqual([...seen].sort(), ["far", "fast", "height", "ok"]);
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

test("every prompt line and button label is true of what G or throttle would do that tick", () => {
  const lines = new Set();
  for (const d of docks)
    for (let dx = -4 * d.r; dx <= 4 * d.r; dx += d.r / 2)
      for (const dy of [-6, 0, 6])
        for (const speed of [0, 3])
          for (const pilot of [true, false])
            for (const berth of ["free", "armed", "held"]) {
              const s = createState();
              s.ship.pos.set(d.x + dx, d.y + dy, d.z);
              s.ship.vel.set(0, 0, speed);
              if (pilot) toggleHelm(s);
              if (berth !== "free") {
                if (!moor(s)) continue;
                step(s, berth === "armed" ? {} : { lift: 1 });
                if (!s.ship.moored) continue;
              }
              const check = mooringCheck(s);
              const o = outcomes(s);
              for (const touch of [false, true]) {
                const line = mooringPrompt(s, check, touch);
                const button = mooringButton(s, check);
                lines.add(line);
                const at = `${dx},${dy} @${speed} ${pilot ? "pilot" : "nobody"} ${berth} ${touch ? "touch" : "keys"}: "${line}"`;
                if (!pilot) assert.deepEqual([line, button], [null, null], at);
                if (line === "G · Moor" || line === "Moor")
                  assert.ok(o.gMoors && !s.ship.moored, at);
                if (line === "G · Cast off")
                  assert.ok(s.ship.moored && !o.gMoors && !o.throttleNow, at);
                if (/^(G · Cast off \(or throttle up\)|Throttle up to cast off)$/.test(line ?? ""))
                  assert.ok(!o.gMoors && o.throttleNow, at);
                if (line === "Let go, then throttle up to cast off")
                  assert.ok(!o.throttleNow && o.throttleLater, at);
                if (/^Too (fast|high|low) to moor$|^Closer to moor$/.test(line ?? ""))
                  assert.ok(!o.gMoors, at);
                if (line === "Too high to moor")
                  assert.ok(check.reason === "height" && check.rise > 0, at);
                if (line === "Too low to moor")
                  assert.ok(check.reason === "height" && check.rise < 0, at);
                if (line === "Too fast to moor") assert.equal(check.reason, "fast", at);
                if (line === "Closer to moor") assert.equal(check.reason, "far", at);
                if (button === "Moor") assert.ok(o.gMoors, at);
                if (button === "Cast off") assert.ok(s.ship.moored && !o.gMoors, at);
              }
            }
  assert.ok(lines.size >= 10, `fixture: ${lines.size} distinct lines`);
});
