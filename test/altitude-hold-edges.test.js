import assert from "node:assert/strict";
import test from "node:test";
import { cell, piece } from "../src/hull.js";
import { liftCapacity, loadWeight } from "../src/lift.js";
import { starter, stats } from "../src/parts.js";
import { createState, install, liftPods, moor, step, toggleHelm, unmoor } from "../src/sim.js";
import { docks } from "../src/terrain.js";
import { Vector3 } from "../vendor/three.core.min.js";

// Altitude hold and lift limit edge cases, through public sim functions and
// plain reads of state. Every run is in open air far from islands (so contact
// never moves the hover demand) unless a test says otherwise. Fixed inputs and
// a seeded PRNG only.

const BAND = 12; // the hover band the sim documents, metres either side of 0
const OPEN_AIR = [0, 0, -20]; // no island within contact reach of the starter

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

function flying(parts, start = 0, target = null) {
  const s = createState();
  if (parts) s.ship.parts = parts;
  s.ship.pos.set(OPEN_AIR[0], start, OPEN_AIR[2]);
  s.ship.altitude = start;
  s.ship.altitudeTarget = target;
  toggleHelm(s);
  return s;
}

const withPod = (type, extra = {}) => {
  const parts = starter();
  parts[cell(0, 2)] = { ...piece(type, 0, 2), ...extra };
  return parts;
};
const overloadedNow = (parts) => {
  const pods = liftPods(parts);
  return pods.length > 0 && liftCapacity(pods) < loadWeight(stats(parts).mass);
};
test("non-finite or non-number lift reads as no command and keeps the hold", () => {
  for (const lift of [Number.NaN, Number.POSITIVE_INFINITY, -Infinity, "1", {}, null, true]) {
    const s = flying(null, 2, 2);
    for (let i = 0; i < 60; i++) step(s, { lift });
    assert.equal(s.ship.altitude, 2, `lift ${String(lift)}: altitude ${s.ship.altitude}`);
    assert.equal(s.ship.altitudeTarget, 2, `lift ${String(lift)}: target`);
  }
});

test("altitude demand stays in the band and never moves more than climb*DT per tick", () => {
  const failures = [];
  for (const seed of [11, 12, 13, 14, 15]) {
    const rand = prng(seed);
    const s = flying(seed % 2 ? withPod("lift") : null, 0, null);
    let lift = 0;
    for (let tick = 1; tick <= 3000; tick++) {
      if (rand() < 0.05) lift = rand() < 0.3 ? 0 : rand() * 2 - 1;
      if (rand() < 0.01) s.ship.altitudeTarget = rand() < 0.2 ? null : rand() * 60 - 30;
      const before = s.ship.altitude;
      const rate = stats(s.ship.parts).climb / 60;
      step(s, { lift });
      const moved = Math.abs(s.ship.altitude - before);
      if (moved > rate * (1 + 1e-12)) failures.push(`seed ${seed} tick ${tick}: moved ${moved}`);
      if (Math.abs(s.ship.altitude) > BAND) failures.push(`seed ${seed} tick ${tick}: out of band`);
      const t = s.ship.altitudeTarget;
      if (t !== null && Math.abs(t) > BAND)
        failures.push(`seed ${seed} tick ${tick}: target ${t} outside the band after a step`);
      if (failures.length > 5) break;
    }
  }
  assert.deepEqual(failures, []);
});

test("an overloaded ship never gains altitude, through cargo loading and pod damage", () => {
  const failures = [];
  let overloadedTicks = 0;
  for (const seed of [21, 22, 23, 24, 25, 26]) {
    const rand = prng(seed);
    const parts = withPod("lift");
    const crate = piece("crate", 0, -2);
    crate.contents = [];
    parts[cell(0, -2)] = crate;
    const s = flying(parts, 8, rand() < 0.5 ? null : 8);
    let lift = 0;
    for (let tick = 1; tick <= 2400; tick++) {
      if (rand() < 0.05) lift = rand() * 2 - 1;
      if (rand() < 0.02) s.ship.altitudeTarget = rand() < 0.2 ? null : rand() * 24 - 12;
      // Load or unload ore, and wear or repair the pod, mid-flight.
      if (rand() < 0.02) {
        const qty = Math.floor(rand() * 20);
        s.ship.parts[cell(0, -2)].contents = qty ? [{ item: "ore", qty }] : [];
      }
      const pod = s.ship.parts[cell(0, 2)];
      if (pod && rand() < 0.02) pod.health = Math.max(1, Math.floor(rand() * 101));
      const over = overloadedNow(s.ship.parts);
      if (over) overloadedTicks++;
      const before = s.ship.altitude;
      step(s, { lift });
      if (over && s.ship.altitude > before)
        failures.push(`seed ${seed} tick ${tick}: overloaded rose ${before} -> ${s.ship.altitude}`);
      if (over && before > -BAND && !(s.ship.altitude < before))
        failures.push(`seed ${seed} tick ${tick}: overloaded did not sink at ${before}`);
      if (failures.length > 5) break;
    }
  }
  assert.ok(overloadedTicks > 1000, `fixture: ${overloadedTicks} overloaded ticks`);
  assert.deepEqual(failures, []);
});

test("a hold set while moored does not move the berth under steering and is sought after casting off", () => {
  const s = createState();
  const dock = docks[0];
  s.ship.pos.set(dock.x, dock.y, dock.z);
  assert.equal(moor(s), true);
  toggleHelm(s);
  s.ship.altitudeTarget = 6;
  // Thrust or lift at a moored helm casts off; steering alone keeps the berth.
  for (let i = 0; i < 120; i++) step(s, { steer: 1 });
  assert.ok(s.ship.moored, "steering alone stays moored");
  assert.deepEqual([s.ship.pos.x, s.ship.pos.y, s.ship.pos.z], [dock.x, dock.y, dock.z]);
  unmoor(s);
  for (let i = 0; i < 300; i++) step(s, {});
  assert.ok(Math.abs(s.ship.altitude - 6) < 1e-9, `altitude ${s.ship.altitude}`);
});

test("the hold works with nobody at the helm and survives a refit", () => {
  const s = createState();
  s.ship.pos.set(...OPEN_AIR);
  s.ship.altitudeTarget = -4;
  for (let i = 0; i < 200; i++) step(s, { lift: 1 }); // not piloting: lift is ignored
  assert.ok(Math.abs(s.ship.altitude + 4) < 1e-9, `altitude ${s.ship.altitude}`);
  install(s, withPod("lift"), false);
  assert.equal(s.ship.altitudeTarget, -4);
  assert.equal(s.ship.altitudeManual, false);
  for (let i = 0; i < 60; i++) step(s, {});
  assert.ok(Math.abs(s.ship.altitude + 4) < 1e-9, `after refit ${s.ship.altitude}`);
});

// A whole-state copy through JSON. Only the fields that are three.js vectors in
// createState() are rebuilt; everything else is plain data already.
function roundTrip(s) {
  const c = JSON.parse(JSON.stringify(s));
  for (const k of ["pos", "vel", "wind"]) c.ship[k] = new Vector3().copy(c.ship[k]);
  for (const k of ["pos", "vel", "run"]) c.player[k] = new Vector3().copy(c.player[k]);
  return c;
}

test("a JSON copy of the whole state mid-manoeuvre continues bit-identically", () => {
  const a = flying(withPod("lift"), 1, 5);
  const input = (i) => ({ thrust: 0.7, steer: 0.3, lift: i > 90 && i < 150 ? 0.8 : 0 });
  for (let i = 0; i < 100; i++) step(a, input(i));
  assert.equal(a.ship.altitudeManual, true, "fixture: copied while flying by hand");
  const b = roundTrip(a);
  for (let i = 100; i < 400; i++) {
    step(a, input(i));
    step(b, input(i));
  }
  assert.equal(JSON.stringify(b), JSON.stringify(a));
});
