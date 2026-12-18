import assert from "node:assert/strict";
import test from "node:test";
import { WIND } from "../src/aero.js";
import { collide } from "../src/contact.js";
import { example } from "../src/hull.js";
import { dockPost, mooringLine, shoreAnchor } from "../src/mooring-layout.js";
import { createState, install, moor, mooringCheck, step, toggleHelm, unmoor } from "../src/sim.js";
import { docks, groundAt, islands } from "../src/terrain.js";
import * as cases from "./mooring-cases.js";

// Away from the docks a slow ship lying close to an island's rim, near the
// height of its top, can moor at the shore. The pose is held exactly like a
// berth, the cast-off rules are the dock's, and only docks run trials.

const json = (s) => JSON.stringify(s);
// The longest rope a shore berth may need (m). The hull's gap to the rim is at
// most SHORE_REACH (6 m) and the stake is 1 m inland, but the starter's
// cleats sit on the deck edge, metres from the sphere that set the gap. Over
// the sweep below the ropes to the stake top run 1.33 to 8.47 m; approaches
// from other starts reached 13.65 m to the anchor at ground level.
const SHORE_LINE_MAX = 16;
const BEARINGS = Array.from({ length: 8 }, (_, k) => (k * Math.PI) / 4 + Math.PI / 32);
const total = (s) => Object.values(s.ship.parts).reduce((sum, p) => sum + p.health, 0);

function rimAlong(land, a) {
  let r = 0;
  while (groundAt(land.x + (r + 0.05) * Math.cos(a), land.z + (r + 0.05) * Math.sin(a)) !== null)
    r += 0.05;
  return r;
}

function finiteEverywhere(value, path = "state") {
  if (typeof value === "number") assert.ok(Number.isFinite(value), path);
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) finiteEverywhere(v, `${path}.${k}`);
}

// At rest beside island `index`'s rim on bearing a, bow along the shore, the
// hull 1.5 m clear of the rim and 1 m above the top inside it, in the wind.
function alongside(index = 1, a = Math.PI / 32, parts = undefined) {
  const land = islands[index];
  const rim = rimAlong(land, a);
  const s = createState();
  if (parts) install(s, parts, true);
  s.ship.wind.set(WIND.x, 0, WIND.z);
  const top = groundAt(land.x + (rim - 1) * Math.cos(a), land.z + (rim - 1) * Math.sin(a));
  s.ship.pos.set(land.x + (rim + 4.5) * Math.cos(a), top + 1, land.z + (rim + 4.5) * Math.sin(a));
  s.ship.altitude = top + 1;
  s.ship.yaw = Math.atan2(-Math.cos(a), -Math.sin(a));
  return s;
}

// The island whose top is under an anchor.
const shoreIsland = (p) =>
  islands.findIndex((land) => Math.hypot(p.x - land.x, p.z - land.z) < land.r * 1.3);

const overlaps = (ship) => collide({ ...ship, pos: ship.pos.clone(), vel: ship.vel.clone() });

// Starts off a rim, tried in this order: 12 m out down to 3 m, then 13 to 16.
const OUTS = [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 13, 14, 15, 16];

// A scripted pilot: start at rest facing the island at the first start in
// OUTS that is clear of rock with no shore in reach, else at the farthest
// clear one. Islands 0 and 3, and 2 and 3, face each other across narrow
// channels, so on the way in the ship may pass within reach of the other
// island's shore; it holds about 1.5 m/s toward this island's centre and
// stops at the first ok check whose anchor is on this island. Null when it
// never gets there.
function start(land, rim, top, a, out) {
  const s = createState();
  s.ship.wind.set(WIND.x, 0, WIND.z);
  s.piloting = true;
  s.ship.pos.set(land.x + (rim + out) * Math.cos(a), top + 1, land.z + (rim + out) * Math.sin(a));
  s.ship.altitude = top + 1;
  s.ship.yaw = Math.atan2(-(land.z - s.ship.pos.z), land.x - s.ship.pos.x);
  return s;
}

function approach(index, a) {
  const land = islands[index];
  const rim = rimAlong(land, a);
  const top = groundAt(land.x + (rim - 1) * Math.cos(a), land.z + (rim - 1) * Math.sin(a));
  const clear = OUTS.map((out) => start(land, rim, top, a, out)).filter(
    (c) => overlaps(c.ship) === null,
  );
  const farthest = clear.reduce((best, c) => {
    const d = (q) => Math.hypot(q.ship.pos.x - land.x, q.ship.pos.z - land.z);
    return best && d(best) >= d(c) ? best : c;
  }, null);
  const s = clear.find((c) => mooringCheck(c).reason === "far") ?? farthest;
  if (!s) return null;
  let maxSpeed = 0;
  for (let t = 0; t < 60 * 60; t++) {
    const check = mooringCheck(s);
    if (check.ok && shoreIsland(check.anchor) === index) return { s, check, maxSpeed };
    const fwd = s.ship.vel.x * Math.cos(s.ship.yaw) - s.ship.vel.z * Math.sin(s.ship.yaw);
    const want = Math.atan2(-(land.z - s.ship.pos.z), land.x - s.ship.pos.x);
    const turn = Math.atan2(Math.sin(want - s.ship.yaw), Math.cos(want - s.ship.yaw));
    step(s, {
      thrust: Math.max(-1, Math.min(1, 0.8 * (1.5 - fwd))),
      steer: Math.max(-1, Math.min(1, -2 * turn)),
    });
    maxSpeed = Math.max(maxSpeed, s.ship.vel.length());
  }
  return null;
}

test("every island, eight bearings: a slow pilot moors at the shore and is held", () => {
  for (const index of islands.keys()) {
    for (const a of BEARINGS) {
      const label = `island ${index} bearing ${((a * 180) / Math.PI).toFixed(1)}`;
      const run = approach(index, a);
      assert.ok(run, `${label}: never reached this island's shore`);
      const { s, check, maxSpeed } = run;
      assert.ok(maxSpeed < 3, `${label}: ${maxSpeed} m/s`);
      assert.equal(check.reason, "ok", label);
      assert.equal(check.kind, "shore", label);
      assert.equal(check.anchor && shoreIsland(check.anchor), index, label);
      assert.equal(groundAt(s.ship.pos.x, s.ship.pos.z), null, `${label}: moored over the top`);
      const health = total(s);
      const episode = json(s.ship.dockContact);
      assert.equal(moor(s), true, label);
      assert.equal(json(s.ship.dockContact), episode, `${label}: moor touched the episode`);
      assert.equal(s.ship.moored.kind, "shore", label);
      assert.deepEqual(s.ship.moored.anchor, check.anchor, label);
      const pose = json({ pos: s.ship.pos, yaw: s.ship.yaw, bank: s.ship.bank });
      for (let i = 0; i < 600; i++) {
        step(s, {});
        assert.equal(overlaps(s.ship), null, `${label}: overlap at tick ${i}`);
      }
      assert.equal(json({ pos: s.ship.pos, yaw: s.ship.yaw, bank: s.ship.bank }), pose, label);
      assert.equal(total(s), health, `${label}: health lost`);
      assert.ok(!s.ship.dockContact || s.ship.dockContact.struck === 0, label);
      finiteEverywhere(JSON.parse(json(s)));
      const { anchor } = s.ship.moored;
      assert.equal(anchor.y, groundAt(anchor.x, anchor.z), label);
      const line = mooringLine(s);
      assert.ok(line, `${label}: no line`);
      const top = { x: anchor.x, y: line.stake.y + line.stake.height, z: anchor.z };
      assert.deepEqual(line.to, top, label);
      assert.ok(line.length <= SHORE_LINE_MAX, `${label}: line ${line.length} m`);
    }
  }
});

test("the shore check reports the anchor, the hull's gap and the rise as plain data", () => {
  const s = alongside();
  const check = mooringCheck(s);
  assert.equal(check.ok, true);
  assert.equal(check.kind, "shore");
  assert.equal(check.dock, null);
  const shore = shoreAnchor(s.ship.pos.x, s.ship.pos.z, s.ship.pos.y);
  assert.deepEqual(check.anchor, { x: shore.x, y: shore.y, z: shore.z });
  assert.equal(check.rise, shore.rise);
  assert.ok(check.distance >= 0 && check.distance <= check.radius, `gap ${check.distance}`);
  assert.equal(check.speed, 0);
  assert.deepEqual(JSON.parse(json(check)), check);
});

test("refusals: far, too fast, too high, too low, garbage and already moored", () => {
  const far = alongside();
  far.ship.pos.set(200, 0, -80);
  const fast = alongside();
  fast.ship.vel.set(3.1, 0, 0);
  const high = alongside();
  high.ship.pos.y += 4.5;
  const low = alongside();
  low.ship.pos.y -= 5.5;
  const garbage = alongside();
  garbage.ship.pos.z = Number.NaN;
  for (const [s, reason, kind] of [
    [far, "far", null],
    [fast, "fast", "shore"],
    [high, "height", "shore"],
    [low, "height", "shore"],
    [garbage, "invalid", null],
  ]) {
    const check = mooringCheck(s);
    assert.equal(check.reason, reason);
    assert.equal(check.kind, kind, reason);
    if (kind === null) assert.equal(check.anchor, null, reason);
    const before = json(s);
    assert.equal(moor(s), false, reason);
    assert.equal(json(s), before, `${reason}: a refusal wrote state`);
  }
  assert.ok(mooringCheck(high).rise > 0 && mooringCheck(low).rise < 0);
  const moored = alongside();
  assert.equal(moor(moored), true);
  assert.equal(mooringCheck(moored).reason, "moored");
  assert.equal(mooringCheck(moored).kind, "shore");
});

test("a dock in reach wins; just outside the berth near island 0 the shore is offered", () => {
  const home = docks[0];
  const s = createState();
  s.ship.pos.set(home.x, home.y, home.z);
  const check = mooringCheck(s);
  const post = dockPost(0);
  assert.equal(check.kind, "dock");
  assert.equal(check.dock, 0);
  assert.deepEqual(check.anchor, { x: post.x, y: post.y + post.height, z: post.z });
  assert.equal(moor(s), true);
  assert.equal(s.ship.moored.kind, "dock");
  assert.deepEqual(s.ship.moored.anchor, check.anchor);
  const outside = createState();
  outside.ship.pos.set(home.x + 5, home.y, home.z + 3);
  assert.ok(Math.hypot(5, 3) > home.r);
  const shore = mooringCheck(outside);
  assert.equal(shore.kind, "shore");
  assert.equal(shore.ok, true);
  assert.equal(shoreAnchor(home.x + 5, home.z + 3, home.y).island, 0);
});

// The shore as a site for the shared cast-off cases: leaving starts no trial.
const shoreSite = {
  berthed(parts) {
    const s = alongside(1, Math.PI / 32, parts);
    assert.equal(moor(s), true);
    toggleHelm(s);
    return s;
  },
  arriving() {
    const s = alongside();
    s.ship.trialRunning = true;
    s.ship.vel.set(0.4, 0, 0);
    toggleHelm(s);
    return s;
  },
  trialOnCastOff: false,
};

test("shore: thrust at the helm casts off", () => cases.throttleCastsOff(shoreSite));
test("shore: casting off by throttle matches pressing G", () =>
  cases.throttleMatchesKey(shoreSite));
test("shore: steering alone or the deadband stays moored", () => cases.steerStaysMoored(shoreSite));
test("shore: a moor made with keys held sticks until a neutral tick", () =>
  cases.heldMoorSticks(shoreSite));
test("shore: a helm gone or without positive health casts nobody off", () =>
  cases.helmlessStays(shoreSite, () => example(false)));

test("a shore moor stops a running trial without a result; leaving starts none", () => {
  const s = shoreSite.arriving();
  s.ship.trialTime = 1;
  s.ship.dockingSpeed = 1.25;
  const time = s.ship.trialTime;
  assert.ok(time > 0.9);
  assert.equal(moor(s), true);
  assert.equal(s.ship.trialRunning, false);
  assert.equal(s.ship.dockingSpeed, 1.25);
  for (let i = 0; i < 120; i++) step(s, {});
  assert.equal(s.ship.trialTime, time);
  for (const leave of [(x) => unmoor(x), (x) => step(x, { thrust: 1 })]) {
    const copy = cases.restoreInto(shoreSite.arriving(), JSON.parse(json(s)));
    leave(copy);
    assert.equal(copy.ship.moored, null);
    assert.equal(copy.ship.trialRunning, false);
    for (let i = 0; i < 60; i++) step(copy, { thrust: 1 });
    assert.equal(copy.ship.trialTime, time);
    assert.equal(copy.ship.dockingSpeed, 1.25);
  }
});

test("a dock moor and cast-off still record and start the trial", () => {
  const s = createState();
  s.ship.vel.set(0.75, 0, 0);
  assert.equal(moor(s), true);
  assert.equal(s.ship.dockingSpeed, 0.75);
  unmoor(s);
  assert.equal(s.ship.trialRunning, true);
  assert.equal(s.ship.trialTime, 0);
});

test("a shore moor opens no dock episode, even beside dock 0", () => {
  const s = createState();
  s.ship.pos.set(docks[0].x + 5, docks[0].y, docks[0].z + 3);
  assert.equal(mooringCheck(s).kind, "shore");
  assert.equal(moor(s), true);
  assert.equal(s.ship.dockContact, null);
  for (let i = 0; i < 600; i++) step(s, {});
  assert.equal(s.ship.impact?.dock ?? null, null);
});

test("JSON round trip while shore-moored and mid-approach continues identically", () => {
  const moored = shoreSite.berthed();
  step(moored, {});
  const mid = alongside(2, Math.PI / 32);
  mid.piloting = true;
  mid.ship.pos.x += 6;
  mid.ship.vel.set(1, 0, 0);
  for (const [label, s] of [
    ["moored", moored],
    ["mid-approach", mid],
  ]) {
    const copy = cases.restoreInto(createState(), JSON.parse(json(s)));
    assert.equal(json(copy), json(s), label);
    for (let i = 0; i < 240; i++) {
      const command = i < 120 ? { steer: 0.3 } : { thrust: -0.5 };
      step(s, command);
      step(copy, command);
      if (i === 60 && label === "mid-approach") {
        assert.equal(moor(s), moor(copy), label);
      }
    }
    assert.equal(json(copy), json(s), label);
  }
});

test("a state saved before shores (moored with no kind or anchor) is a dock berth", () => {
  const live = createState();
  assert.equal(moor(live), true);
  const old = JSON.parse(json(live));
  old.ship.moored = { x: old.ship.pos.x, y: old.ship.pos.y, z: old.ship.pos.z };
  const s = cases.restoreInto(createState(), old);
  assert.equal(mooringCheck(s).reason, "moored");
  assert.equal(mooringCheck(s).kind, "dock");
  for (let i = 0; i < 60; i++) step(s, {});
  assert.deepEqual(s.ship.moored, old.ship.moored);
  const byKey = cases.restoreInto(createState(), JSON.parse(json(s)));
  unmoor(byKey);
  assert.equal(byKey.ship.trialRunning, true);
  assert.equal(byKey.ship.trialTime, 0);
});

test("shore approach and moor are deterministic", () => {
  const run = () => {
    const { s } = approach(3, BEARINGS[2]);
    moor(s);
    for (let i = 0; i < 120; i++) step(s, {});
    return json(s);
  };
  assert.equal(run(), run());
});
