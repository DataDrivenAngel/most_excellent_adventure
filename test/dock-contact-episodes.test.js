import assert from "node:assert/strict";
import test from "node:test";
import { dockContact } from "../src/contact.js";
import { example } from "../src/hull.js";
import { damage } from "../src/parts.js";
import { createState, install, moor, step, unmoor } from "../src/sim.js";
import { docks } from "../src/terrain.js";
import { Vector3 } from "../vendor/three.core.min.js";

// Dock contact episodes under adversarial touch patterns. The ship is driven
// kinematically: each tick the test sets its pose and velocity, then steps. A touch is a tick with
// the hull inside the dock sensor, moving straight at the dock point. Contact
// speeds are read back with dockContact after the step, which is what the sim
// saw that tick. Fixed inputs and a seeded PRNG only.

const REARM = 30; // ticks clear of the dock and its berth that end an episode

function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const total = (s) => Object.values(s.ship.parts).reduce((sum, p) => sum + p.health, 0);

// Health one strike at `speed` takes from a fresh copy of `part`, by the sim's
// own damage rule.
function lossFor(part, speed) {
  const probe = { part: { ...part, health: 100 } };
  damage(probe, { part: "part", speed });
  return 100 - probe.part.health;
}

// An approach line to dock `index`: a unit direction from the dock out to the
// ship, and the largest distance along it at which the hull still touches.
function approach(index, parts) {
  const dock = docks[index];
  const dir = index === 0 ? new Vector3(-1, 0, -3).normalize() : new Vector3(0, 0, -1);
  const s = createState();
  if (parts) install(s, parts(), false);
  let lo = 0;
  let hi = 20;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    s.ship.pos.set(dock.x + dir.x * mid, dock.y, dock.z + dir.z * mid);
    if (dockContact(s.ship)) lo = mid;
    else hi = mid;
  }
  return { dock, dir, touch: lo - 0.05 };
}

function rig(parts) {
  const s = createState();
  if (parts) install(s, parts(), false);
  return s;
}

// One tick at distance r along the line, closing at `speed` (0 = holding still).
function tick(s, line, r, speed) {
  const { dock, dir } = line;
  s.ship.pos.set(dock.x + dir.x * r, dock.y, dock.z + dir.z * r);
  s.ship.vel.set(-dir.x * speed, 0, -dir.z * speed);
  s.ship.altitude = dock.y;
  step(s, {});
  return dockContact(s.ship);
}

const metal = () => {
  const parts = example(false);
  for (const p of Object.values(parts)) p.material = "metal";
  return parts;
};

for (const [label, parts] of [
  ["wooden starter", null],
  ["all-metal skiff", metal],
]) {
  test(`${label}: any order of touches in one episode costs exactly its peak`, () => {
    const line = approach(0, parts);
    const rand = prng(7);
    for (let run = 0; run < 20; run++) {
      const s = rig(parts);
      const before = total(s);
      let peak = 0;
      let struck = null;
      const touches = 2 + Math.floor(rand() * 6);
      for (let i = 0; i < touches; i++) {
        const hit = tick(s, line, line.touch, 1.5 + rand() * 9);
        assert.ok(hit, "fixture: the touch reaches the dock");
        if (hit.speed > peak) [peak, struck] = [hit.speed, s.ship.parts[hit.part]];
        const gap = Math.floor(rand() * (REARM - 1));
        for (let k = 0; k < gap; k++) tick(s, line, 6, 0);
      }
      assert.ok(lossFor(struck, peak) > 0, `fixture: run ${run} struck`);
      assert.equal(before - total(s), lossFor(struck, peak), `run ${run}, peak ${peak}`);
    }
  });
}

test("ram then graze costs the same as graze then ram", () => {
  const line = approach(0);
  const cost = (speeds) => {
    const s = rig();
    const before = total(s);
    for (const v of speeds) {
      tick(s, line, line.touch, v);
      for (let k = 0; k < 5; k++) tick(s, line, 6, 0);
    }
    return before - total(s);
  };
  assert.equal(cost([2, 8]), cost([8, 2]));
  assert.equal(cost([8, 2]), cost([8]));
});

// Touch once every `period` ticks from outside the berth (6 m out), 310 ticks.
// Returns the health lost, the peak closing speed and the sum of what each
// touch would cost on its own.
function jitter(period) {
  const line = approach(0);
  const s = rig();
  const before = total(s);
  let peak = 0;
  let each = 0;
  let part = null;
  for (let t = 0; t < 310; t++) {
    const touching = t % period === 0;
    const hit = tick(s, line, touching ? line.touch : 6, touching ? 4 : 0);
    if (!touching) continue;
    peak = Math.max(peak, hit.speed);
    part = s.ship.parts[hit.part];
    each += lossFor(part, hit.speed);
  }
  return { lost: before - total(s), peak, each, part };
}

test("jitter that comes back within the rearm window costs one strike at its peak", () => {
  for (const period of [1, 2, 5, 29, REARM]) {
    const { lost, peak, part } = jitter(period);
    assert.equal(lost, lossFor(part, peak), `period ${period}`);
  }
});

test("a touch after a full rearm window clear of the berth is a new strike", () => {
  for (const period of [REARM + 1, 60]) {
    const { lost, each, peak, part } = jitter(period);
    assert.ok(each > lossFor(part, peak), "fixture: more than one touch");
    assert.equal(lost, each, `period ${period}`);
  }
});

test("a touch at a second dock is its own strike, even straight after the first", () => {
  const first = approach(0);
  const second = approach(1);
  const s = rig();
  const before = total(s);
  const a = tick(s, first, first.touch, 6);
  const b = tick(s, second, second.touch, 6);
  assert.equal(s.ship.dockContact.dock, 1);
  const cost = lossFor(s.ship.parts[a.part], a.speed) + lossFor(s.ship.parts[b.part], b.speed);
  assert.equal(before - total(s), cost);
});

// known: this pins a limit of the current rule, which a later change is expected to move. The
// berthed episode lasts while the hull stays in the berth, so after a cast-off a ram there costs
// nothing at any speed: moor, cast off, then 600 ticks into the dock at 8 or 20 m/s lose no health,
// where a fresh approach at those speeds loses 49 and 100 in one tick.
test("current rule: rams at 8 m/s in the berth after a cast-off stay in the berthed episode and cost nothing", () => {
  const line = approach(0);
  const s = rig();
  const before = total(s);
  const first = tick(s, line, line.touch, 6);
  const cost = lossFor(s.ship.parts[first.part], first.speed);
  assert.ok(cost > 0, "fixture: the touch struck");
  assert.equal(before - total(s), cost);
  tick(s, line, line.touch, 0);
  assert.equal(moor(s), true, "fixture: slow and in the berth");
  assert.equal(s.ship.dockContact.berthed, true, "mooring opens a berthed episode");
  unmoor(s);
  for (let i = 0; i < 10; i++) {
    const hit = tick(s, line, line.touch, 8);
    assert.ok(hit?.speed > 7, `fixture: brush ${i} drives into the dock`);
  }
  assert.equal(s.ship.dockContact.berthed, true, "still the berthed episode");
  assert.equal(before - total(s), cost);
});

// Rebuild a state from its JSON: the vector fields become Vector3 again.
function revive(json) {
  const s = JSON.parse(json);
  const vec = (o) => new Vector3(o.x, o.y, o.z);
  for (const k of ["pos", "vel", "wind"]) s.ship[k] = vec(s.ship[k]);
  for (const k of ["pos", "vel", "run"]) s.player[k] = vec(s.player[k]);
  return s;
}

test("saving and restoring mid-episode as JSON changes nothing that follows", () => {
  const line = approach(0);
  const play = (save) => {
    let s = rig();
    tick(s, line, line.touch, 4);
    for (let k = 0; k < 10; k++) tick(s, line, 6, 0);
    if (save) s = revive(JSON.stringify(s));
    tick(s, line, line.touch, 7);
    for (let k = 0; k < 60; k++) tick(s, line, 6, 0);
    return JSON.stringify(s);
  };
  const plain = play(false);
  assert.equal(play(true), plain);
  assert.ok(JSON.parse(plain).ship.parts, "fixture: the state is JSON");
});

test("pressing moor every tick through one fast pass costs the same as no presses", () => {
  const dock = docks[0];
  const pass = (press) => {
    const s = createState();
    s.ship.pos.set(dock.x, dock.y, dock.z);
    s.ship.vel.set(8, 0, 0);
    const before = total(s);
    for (let i = 0; i < 30; i++) {
      if (press) assert.equal(moor(s), false, "too fast to berth");
      s.ship.vel.set(8, 0, 0);
      step(s, {});
    }
    return before - total(s);
  };
  const quiet = pass(false);
  assert.ok(quiet > 0, "fixture: the pass strikes the dock");
  assert.equal(pass(true), quiet);
});
