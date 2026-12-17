import assert from "node:assert/strict";
import test from "node:test";
import { dockContact, dockImpact } from "../src/contact.js";
import { example, lookout } from "../src/hull.js";
import { starter } from "../src/parts.js";
import { createState, install, moor, step, toggleHelm, unmoor } from "../src/sim.js";
import { docks } from "../src/terrain.js";

// Dock impacts come from contact, once per contact episode, never from the moor
// key. The dock is a contact sensor (a sphere at the dock point), not a solid:
// nothing pushes the hull out, so a ship can sit in its berth. All runs are
// deterministic.

const dock = docks[0];

const totalHealth = (parts) => Object.values(parts).reduce((sum, p) => sum + p.health, 0);

// A fresh state with the ship at a pose and velocity.
function shipAt(x, z, vel = [0, 0, 0]) {
  const s = createState();
  s.ship.pos.set(x, dock.y, z);
  s.ship.vel.set(...vel);
  return s;
}

// Step `ticks` times and count the ticks on which the ship lost health.
function hits(s, ticks, input = {}, each = () => {}) {
  let count = 0;
  let health = totalHealth(s.ship.parts);
  for (let i = 0; i < ticks; i++) {
    each(i);
    step(s, input);
    const now = totalHealth(s.ship.parts);
    if (now < health) count++;
    health = now;
  }
  return count;
}

// Damage belongs to a collision, not to a key press. Pressing moor again and
// again at speed inside the dock radius hits nothing new.
test("repeated too-fast moor presses cause no damage by themselves", () => {
  const s = createState();
  s.ship.pos.set(dock.x, dock.y, dock.z);
  s.ship.vel.set(8, 0, 0);
  const before = totalHealth(s.ship.parts);
  for (let i = 0; i < 10; i++) assert.equal(moor(s), false);
  assert.equal(totalHealth(s.ship.parts), before);
});

test("a too-fast moor is refused and changes nothing", () => {
  const s = shipAt(dock.x, dock.z, [8, 0, 0]);
  const before = JSON.stringify(s);
  assert.equal(moor(s), false);
  assert.equal(JSON.stringify(s), before);
});

test("no dock in reach means no damage", () => {
  const s = shipAt(100, 100, [8, 0, 0]); // far from every dock
  const before = totalHealth(s.ship.parts);
  assert.equal(moor(s), false);
  assert.equal(hits(s, 60), 0);
  assert.equal(totalHealth(s.ship.parts), before);
});

test("a slow, clean berth takes no damage", () => {
  const s = shipAt(dock.x, dock.z);
  assert.equal(moor(s), true); // berths cleanly
  assert.equal(hits(s, 60), 0);
  assert.equal(totalHealth(s.ship.parts), 400); // undamaged
});

// A ship that rams straight through the dock with no key pressed must take the
// impact, once.
test("flying through a dock at speed with no key press damages exactly once", () => {
  const s = createState();
  s.ship.pos.set(dock.x - 14, dock.y, dock.z);
  s.ship.vel.set(14, 0, 0);
  let hits = 0;
  let health = totalHealth(s.ship.parts);
  for (let i = 0; i < 240; i++) {
    step(s);
    const now = totalHealth(s.ship.parts);
    if (now < health) hits++;
    health = now;
  }
  assert.equal(hits, 1);
});

// The strike lands on the part driven hardest into the dock, costs exactly one
// hit's health and shows on ship.impact like an island strike.
test("a dock strike is attributed to the struck part and shown on the HUD", () => {
  const s = shipAt(dock.x - 14, dock.z, [14, 0, 0]);
  let impact = null;
  const count = hits(s, 240, {}, () => {
    impact ??= s.ship.impact;
  });
  impact ??= s.ship.impact;
  assert.equal(count, 1);
  assert.ok(impact, "the strike should set ship.impact");
  assert.equal(impact.part, "hull"); // the bow meets the dock first
  // Exactly one hit's worth of health, from the recorded closing speed.
  assert.equal(totalHealth(s.ship.parts), 400 - Math.round((impact.speed - 3) * 12));
});

test("an impact shows on ship.impact and clears after its display time", () => {
  const s = shipAt(dock.x - 14, dock.z, [14, 0, 0]);
  let struckAt = null;
  for (let i = 0; i < 240 && struckAt === null; i++) {
    step(s);
    if (s.ship.impact) struckAt = s.time;
  }
  assert.ok(struckAt !== null);
  const { until } = s.ship.impact;
  assert.equal(until, struckAt + 1.5);
  while (s.ship.impact && s.time < until + 1) step(s);
  assert.equal(s.ship.impact, null);
  assert.ok(s.time >= until && s.time < until + 1 / 60 + 1e-9, `cleared at ${s.time}`);
});

// Hold the hull pressed into the dock at a closing speed above the threshold
// every tick: only the first tick of the episode strikes.
test("lingering in contact for many ticks damages once", () => {
  const s = shipAt(dock.x - 5, dock.z, [5, 0, 0]);
  const count = hits(s, 300, {}, () => {
    s.ship.pos.set(dock.x - 5, dock.y, dock.z);
    s.ship.vel.set(5, 0, 0);
  });
  assert.equal(count, 1);
  assert.equal(s.ship.dockContact.dock, 0);
});

// At full thrust the ship settles near 11 m/s. It crosses the dock, runs on
// clear of it, then reverses back through: two contacts, two impacts.
test("leaving the dock and coming back damages a second time", () => {
  const s = shipAt(dock.x - 20, dock.z, [11, 0, 0]);
  toggleHelm(s);
  assert.equal(hits(s, 220, { thrust: 1 }), 1); // turn back short of the far dock
  assert.ok(s.ship.pos.x > dock.x + 12, `should be well clear, at x ${s.ship.pos.x}`);
  assert.equal(s.ship.dockContact, null); // re-armed
  assert.equal(hits(s, 720, { thrust: -1 }), 1);
  assert.ok(s.ship.pos.x < dock.x - 8, `should have come back through, at x ${s.ship.pos.x}`);
});

// Flicker in and out of contact faster than the re-arm time: one impact.
// Slower than the re-arm time, each return is a new contact.
test("jitter at the sensor edge does not multiply damage", () => {
  for (const [period, expected] of [
    [1, 1],
    [5, 1],
    [40, 3],
  ]) {
    const s = shipAt(dock.x - 12, dock.z);
    const count = hits(s, 240, {}, (i) => {
      const inside = Math.floor(i / period) % 2 === 1;
      s.ship.pos.set(dock.x - (inside ? 5 : 12), dock.y, dock.z);
      s.ship.vel.set(5, 0, 0);
    });
    assert.equal(count, expected, `period ${period}`);
  }
});

test("a slow arrival damages nothing and can moor", () => {
  const s = shipAt(dock.x - 7, dock.z, [3, 0, 0]);
  const before = totalHealth(s.ship.parts);
  let moored = false;
  for (let i = 0; i < 600 && !moored; i++) {
    step(s);
    moored = moor(s);
  }
  assert.ok(moored, "the ship should drift into the berth and moor");
  assert.equal(s.ship.dockContact.dock, 0); // it touched the dock on the way in
  assert.equal(totalHealth(s.ship.parts), before);
});

test("a moored ship is not damaged and casting off is not a new contact", () => {
  const s = shipAt(dock.x, dock.z);
  s.ship.wind.set(6, 0, 2);
  assert.equal(moor(s), true);
  assert.equal(hits(s, 600), 0);
  unmoor(s);
  toggleHelm(s);
  assert.equal(hits(s, 240, { thrust: 1 }), 0); // drives out through the dock
  assert.equal(totalHealth(s.ship.parts), 400);
});

// The spawn berth at the origin lies in the home dock's berth, and the dock
// point sits beside the starboard engine's path out of it.
test("leaving the spawn berth at full thrust brushes the dock only when not cast off", () => {
  const depart = (berthed) => {
    const s = createState();
    if (berthed) {
      assert.equal(moor(s), true);
      unmoor(s);
    }
    toggleHelm(s);
    return hits(s, 300, { thrust: 1 });
  };
  assert.equal(depart(true), 0);
  assert.equal(depart(false), 1); // a ship that was never berthed does strike it
});

test("refitting at the dock does not start a new contact", () => {
  const s = shipAt(dock.x, dock.z);
  assert.equal(moor(s), true);
  step(s);
  install(s, example(true), true);
  assert.equal(hits(s, 120), 0);
  unmoor(s);
  toggleHelm(s);
  assert.equal(hits(s, 240, { thrust: 1 }), 0);
});

// The broad phase must never drop a contact the full test would find.
test("dockContact matches a brute-force check over every dock", () => {
  const ships = { starter: starter(), skiff: example(false), lookout: lookout() };
  let touching = 0;
  for (const [name, parts] of Object.entries(ships)) {
    const s = createState();
    install(s, parts, true);
    for (const [index, d] of docks.entries()) {
      for (let dx = -14; dx <= 14; dx += 1.75)
        for (let dz = -10; dz <= 10; dz += 1.25)
          for (const dy of [-6, -2, 0, 3])
            for (const yaw of [0, 1.1, -2.4]) {
              s.ship.pos.set(d.x + dx, d.y + dy, d.z + dz);
              s.ship.yaw = yaw;
              s.ship.bank = yaw / 5;
              s.ship.vel.set(3, -1, 2);
              const brute = docks.map((k) => dockImpact(s.ship, k));
              const first = brute.findIndex((h) => h);
              const expected = first < 0 ? null : { dock: first, ...brute[first] };
              assert.deepEqual(dockContact(s.ship), expected, `${name} at dock ${index}`);
              if (expected) touching++;
            }
    }
  }
  assert.ok(touching > 100, "the grid should exercise many contacts");
});

test("dock contact runs are deterministic and the episode is plain data", () => {
  const episodes = [];
  const run = () => {
    const s = shipAt(dock.x - 20, dock.z, [5.5, 0, 0]);
    toggleHelm(s);
    for (let i = 0; i < 200; i++) step(s, { thrust: 0.5 });
    episodes.push(s.ship.dockContact);
    for (let i = 0; i < 400; i++) step(s, { thrust: -0.5 });
    return s;
  };
  const a = run();
  const b = run();
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  const [episode] = episodes;
  assert.ok(episode, "the ship should be in contact mid-run");
  assert.deepEqual(JSON.parse(JSON.stringify(episode)), episode);
  assert.deepEqual(Object.keys(episode).sort(), ["clear", "dock"]);
});
