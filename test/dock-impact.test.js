import assert from "node:assert/strict";
import test from "node:test";
import { dockContact, dockImpact } from "../src/contact.js";
import { example, lookout, pieces } from "../src/hull.js";
import { starter } from "../src/parts.js";
import { createState, install, moor, step, toggleHelm, unmoor } from "../src/sim.js";
import { docks } from "../src/terrain.js";
import { Euler, Quaternion, Vector3 } from "../vendor/three.core.min.js";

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

// The fixed starter's collider spheres, written out here (they mirror
// contact.js) so the tests derive closing speeds without reading them back from
// the code under test.
const STARTER_SPHERES = [];
for (const side of [-1, 1]) {
  for (let x = -4; x <= 3; x++) STARTER_SPHERES.push(["hull", x, -0.86, side * 0.69, 1.02]);
  for (let x = -5; x <= -2.5; x += 0.5)
    STARTER_SPHERES.push([side < 0 ? "port" : "starboard", x, -0.8, side * 2.46, 0.56]);
}
STARTER_SPHERES.push(["hull", 4, -0.6, 0, 1.12], ["hull", 4.95, -0.15, 0, 0.72]);
for (let i = 0; i < 4; i++)
  STARTER_SPHERES.push(["hull", 5.3 + i * 0.36, 0.32 + i * 0.18, 0, 0.25]);
for (let y = 0; y <= 7.25; y += 0.5) STARTER_SPHERES.push(["mast", 0, y, 0, 0.3]);
const DOCK_SPHERE = 1;

// The starter sphere driven hardest into dock `d` this tick, as { part, speed },
// or null when none touches: the closing speed is the ship velocity along the
// line from the sphere's centre to the dock point.
function closing(ship, d) {
  const rotation = new Quaternion().setFromEuler(new Euler(ship.bank, ship.yaw, 0, "YXZ"));
  const point = new Vector3(d.x, d.y, d.z);
  let best = null;
  for (const [part, x, y, z, r] of STARTER_SPHERES) {
    const toDock = point.clone().sub(new Vector3(x, y, z).applyQuaternion(rotation).add(ship.pos));
    if (toDock.length() >= r + DOCK_SPHERE) continue;
    const speed = Math.max(0, toDock.normalize().dot(ship.vel));
    if (!best || speed > best.speed) best = { part, speed };
  }
  return best;
}

// Health a wooden part loses to a strike at `speed` (parts.damage).
const loss = (speed) => (speed > 3 ? Math.round((speed - 3) * 12) : 0);

// Health the dock rule should take, derived from the closing speed (see
// closing) after each tick, null for no contact: contact ticks group into
// episodes that end after 30 ticks clear of the dock, and each episode costs
// loss() at its fastest closing speed. Runs here stay outside every berth.
const REARM_TICKS = 30;
function expectedLoss(closings) {
  let total = 0;
  let peak = 0;
  let clear = REARM_TICKS;
  for (const speed of closings) {
    if (speed !== null) {
      clear = 0;
      peak = Math.max(peak, speed);
    } else if (++clear === REARM_TICKS) {
      total += loss(peak);
      peak = 0;
    }
  }
  return total + loss(peak);
}

// A piloted full-thrust pass along +x with the dock `dz` m off the centre line
// (positive is to starboard) and the ship `rise` m above the dock. Records the
// peak closing speed and part, the ticks that cost health and every impact.
function pass(dz, rise) {
  const s = createState();
  s.ship.pos.set(dock.x - 30, dock.y + rise, dock.z - dz);
  s.ship.altitude = dock.y + rise;
  s.ship.vel.set(11, 0, 0);
  toggleHelm(s);
  let peak = { part: null, speed: 0 };
  let drops = 0;
  let health = totalHealth(s.ship.parts);
  const impacts = [];
  for (let i = 0; i < 240; i++) {
    step(s, { thrust: 1 });
    const hit = closing(s.ship, dock);
    if (hit && hit.speed > peak.speed) peak = hit;
    if (s.ship.impact && s.ship.impact !== impacts.at(-1)) impacts.push(s.ship.impact);
    const now = totalHealth(s.ship.parts);
    if (now < health) drops++;
    health = now;
  }
  return { s, peak, drops, impacts };
}

// Step `ticks` times and count the strikes: the dock contact episodes that
// cost health, plus every other tick that did. While an episode's peak is
// still rising its strike can take health on more than one tick; that is one
// strike.
function hits(s, ticks, input = {}, each = () => {}) {
  let count = 0;
  let health = totalHealth(s.ship.parts);
  let struck = null;
  for (let i = 0; i < ticks; i++) {
    each(i);
    step(s, input);
    const now = totalHealth(s.ship.parts);
    const episode = s.ship.dockContact;
    if (now < health && (!episode || episode !== struck)) count++;
    if (now < health) struck = episode;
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
// impact, once, at its peak closing speed.
test("flying through a dock at speed with no key press damages exactly once", () => {
  const s = shipAt(dock.x - 14, dock.z, [14, 0, 0]);
  let peak = 0;
  const count = hits(s, 240, {}, () => {
    if (s.time > 0) peak = Math.max(peak, closing(s.ship, dock)?.speed ?? 0);
  });
  peak = Math.max(peak, closing(s.ship, dock)?.speed ?? 0);
  assert.equal(count, 1);
  assert.equal(s.ship.parts.hull.health, 100 - loss(peak));
  assert.equal(totalHealth(s.ship.parts), 400 - loss(peak));
});

// A pass 2.7 m to starboard, 0.8 m high, first grazes the hull spheres at a
// walking pace, then drives the starboard engine almost straight through the
// dock at about 10.5 m/s. That is one strike, on the engine, sized by its peak.
test("an off-axis pass strikes the starboard engine once, at its peak closing speed", () => {
  const { s, peak, drops, impacts } = pass(2.7, 0.8);
  assert.equal(peak.part, "starboard");
  assert.ok(peak.speed > 10 && peak.speed < 11, `peak ${peak.speed}`);
  assert.equal(drops, 1);
  assert.equal(s.ship.parts.starboard.health, 100 - loss(peak.speed));
  assert.equal(totalHealth(s.ship.parts), 400 - loss(peak.speed));
  assert.equal(impacts.at(-1).part, "starboard");
});

// 2.46 m to starboard the hull grazes the dock first at under 3 m/s, which
// shows on the HUD but costs nothing; the engine that follows at nearly 9 m/s
// must still cost what its closing speed implies.
test("a graze that opens the episode does not hide the harder hit after it", () => {
  const { s, peak, drops, impacts } = pass(2.46, 0);
  assert.equal(peak.part, "starboard");
  assert.ok(peak.speed > 8 && peak.speed < 9.5, `peak ${peak.speed}`);
  assert.equal(drops, 1);
  assert.equal(s.ship.parts.starboard.health, 100 - loss(peak.speed));
  assert.equal(totalHealth(s.ship.parts), 400 - loss(peak.speed));
  assert.equal(impacts[0].part, "hull"); // the graze
  assert.ok(impacts[0].speed > 1 && impacts[0].speed < 3, `graze ${impacts[0].speed}`);
  assert.equal(impacts.at(-1).part, "starboard");
});

// On the centre line the bow's tip touches first at a glancing angle; the
// next tick the bow meets the dock head on. The episode costs what its peak
// closing speed implies, and only the hull pays it.
test("a centre-line pass costs what its peak closing speed implies", () => {
  const { s, peak, impacts } = pass(0, 0);
  assert.equal(peak.part, "hull");
  assert.ok(peak.speed > 10, `peak ${peak.speed}`);
  assert.equal(s.ship.parts.hull.health, 100 - loss(peak.speed));
  assert.equal(totalHealth(s.ship.parts), 400 - loss(peak.speed));
  assert.equal(impacts.at(-1).part, "hull");
  assert.equal(impacts.at(-1).speed, Math.max(...impacts.map((i) => i.speed)));
});

// The HUD tells a dock strike from an island one by ship.impact.dock.
test("a dock strike names its dock on ship.impact and an island strike names none", () => {
  const { impacts } = pass(2.7, 0.8);
  assert.ok(impacts.length > 0);
  for (const impact of impacts) assert.equal(impact.dock, 0);
  const far = docks[1];
  const s = shipAt(far.x - 14, far.z, [14, 0, 0]);
  s.ship.pos.y = far.y;
  let impact = null;
  for (let i = 0; i < 120 && !impact; i++) {
    step(s);
    impact = s.ship.impact;
  }
  assert.equal(impact?.dock, 1);
  const cliff = createState(); // full thrust into the practice island's cliff
  cliff.ship.pos.set(1, -1, 0);
  cliff.ship.altitude = -1;
  cliff.ship.yaw = -Math.PI / 2;
  assert.ok(moor(cliff));
  unmoor(cliff);
  toggleHelm(cliff);
  let island = null;
  for (let i = 0; i < 150 && !island; i++) {
    step(cliff, { thrust: 1 });
    island = cliff.ship.impact;
  }
  assert.ok(island, "the cliff should strike the hull");
  assert.equal(island.dock, null);
  assert.deepEqual(JSON.parse(JSON.stringify(island)), island);
});

const IMPACT_KEYS = ["dock", "health", "part", "speed", "type", "until"];

// ship.impact has one shape for dock and island strikes, and its health
// follows the struck part each time the peak rule lowers it again.
test("a dock strike's impact has the island shape and follows the part's health", () => {
  const s = shipAt(dock.x - 14, dock.z, [14, 0, 0]);
  let shown = null;
  let raises = 0;
  for (let i = 0; i < 120; i++) {
    step(s);
    const { impact } = s.ship;
    if (!impact || impact === shown) continue;
    shown = impact;
    raises++;
    assert.deepEqual(Object.keys(impact).sort(), IMPACT_KEYS);
    assert.equal(impact.dock, 0);
    assert.equal(impact.type, s.ship.parts[impact.part].type);
    assert.equal(impact.health, s.ship.parts[impact.part].health);
    assert.deepEqual(JSON.parse(JSON.stringify(impact)), impact);
  }
  assert.ok(raises > 1, "the peak rule should raise this strike");
  assert.equal(shown.health, s.ship.parts.hull.health);
  assert.equal(shown.health, 100 - (400 - totalHealth(s.ship.parts)));
});

// A placed engine broken by a dock strike leaves as debris like any broken
// part, and the impact still reads it.
test("a dock strike that breaks a placed engine sheds it as debris", () => {
  const ENGINE = "p-2_2_0"; // the skiff's starboard engine
  const s = createState();
  install(s, example(false), true);
  s.ship.parts[ENGINE].health = 20;
  // A steady 10 m/s pass, unpiloted, with the dock 2.4 m to starboard: the
  // deck edge grazes it, then the engine drives into it at about 9 m/s.
  s.ship.pos.set(dock.x - 16, dock.y, dock.z - 2.4);
  let impact = null;
  for (let i = 0; i < 180; i++) {
    s.ship.vel.set(10, 0, 0);
    s.ship.altitude = dock.y;
    step(s);
    if (s.ship.impact?.part === ENGINE) impact = s.ship.impact;
    assert.deepEqual(JSON.parse(JSON.stringify(s.ship.debris)), s.ship.debris);
  }
  assert.ok(impact, "the engine should take the strike");
  assert.equal(Object.hasOwn(s.ship.parts, ENGINE), false);
  assert.equal(s.ship.debris.length, 1);
  assert.equal(s.ship.debris[0].type, "cruise");
  assert.deepEqual(impact, { ...impact, part: ENGINE, type: "cruise", health: 0, dock: 0 });
  assert.equal(
    pieces(s.ship.parts).every(([, p]) => p.health > 0),
    true,
  );
  const json = JSON.parse(JSON.stringify({ impact: s.ship.impact, contact: s.ship.dockContact }));
  assert.deepEqual(json, { impact: s.ship.impact, contact: s.ship.dockContact });
});

test("an impact shows on ship.impact and clears after its display time", () => {
  const s = shipAt(dock.x - 14, dock.z, [14, 0, 0]);
  let struckAt = null;
  let impact = null;
  for (let i = 0; i < 120; i++) {
    step(s);
    if (s.ship.impact && s.ship.impact !== impact) struckAt = s.time; // raised to a new peak
    impact = s.ship.impact;
  }
  assert.ok(struckAt !== null && impact);
  const { until } = impact;
  assert.equal(until, struckAt + 1.5);
  while (s.ship.impact && s.time < until + 1) step(s);
  assert.equal(s.ship.impact, null);
  assert.ok(s.time >= until && s.time < until + 1 / 60 + 1e-9, `cleared at ${s.time}`);
});

// Hold the hull pressed into the dock at a closing speed above the threshold
// every tick: only the first tick of the episode strikes.
test("lingering in contact for many ticks damages once", () => {
  const s = shipAt(dock.x - 5, dock.z, [5, 0, 0]);
  const closings = [];
  const count = hits(s, 300, {}, (i) => {
    if (i > 0) closings.push(closing(s.ship, dock)?.speed ?? null); // the last tick's
    s.ship.pos.set(dock.x - 5, dock.y, dock.z);
    s.ship.vel.set(5, 0, 0);
  });
  closings.push(closing(s.ship, dock)?.speed ?? null);
  assert.equal(count, 1);
  assert.equal(s.ship.dockContact.dock, 0);
  assert.ok(
    closings.every((c) => c > 3),
    "pressed in above the damage speed every tick",
  );
  const c = Math.max(...closings);
  assert.equal(totalHealth(s.ship.parts), 400 - loss(c));
});

// Pressed into the dock at a closing speed that rises, falls and rises again:
// the episode costs what its fastest tick implies, never more.
test("a strike raised within one episode costs no more than its peak implies", () => {
  const speeds = [4, 6, 5, 6.5, 3, 6.5, 6, 6.25];
  const s = shipAt(dock.x - 5, dock.z);
  let peak = 0;
  const count = hits(s, speeds.length * 20, {}, (i) => {
    if (i > 0) peak = Math.max(peak, closing(s.ship, dock)?.speed ?? 0); // the last tick's
    s.ship.pos.set(dock.x - 5, dock.y, dock.z);
    s.ship.vel.set(speeds[Math.floor(i / 20)], 0, 0);
  });
  peak = Math.max(peak, closing(s.ship, dock)?.speed ?? 0);
  assert.equal(count, 1);
  assert.ok(peak > 5, `peak ${peak}`);
  assert.equal(totalHealth(s.ship.parts), 400 - loss(peak));
  assert.equal(s.ship.dockContact.struck, peak);
});

// At full thrust the ship settles near 11 m/s. It crosses the dock, runs on
// clear of it, then reverses back through: two contacts, two impacts. A metal
// hull survives both, so the ship does not founder at the second.
test("leaving the dock and coming back damages a second time", () => {
  const s = shipAt(dock.x - 20, dock.z, [11, 0, 0]);
  s.ship.parts.hull.material = "metal";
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
    const closings = [];
    const count = hits(s, 240, {}, (i) => {
      if (i > 0) closings.push(closing(s.ship, dock)?.speed ?? null); // the last tick's
      const inside = Math.floor(i / period) % 2 === 1;
      s.ship.pos.set(dock.x - (inside ? 5 : 12), dock.y, dock.z);
      s.ship.vel.set(5, 0, 0);
    });
    closings.push(closing(s.ship, dock)?.speed ?? null);
    assert.equal(count, expected, `period ${period}`);
    // Periods 1 and 5 are one episode and lose one strike's loss() at its
    // peak; period 40 re-arms between visits and loses its three strikes.
    assert.equal(
      totalHealth(s.ship.parts),
      400 - expectedLoss(closings),
      `period ${period} health`,
    );
  }
});

// The re-arm time is exactly 30 ticks: a 5 m/s contact, N ticks clear of the
// dock and its berth, then a 7 m/s contact. After 29 clear ticks the second
// contact raises the first strike; after 30 it is a strike of its own.
test("an episode ends after exactly 30 ticks clear of the dock", () => {
  const run = (clearTicks) => {
    const s = shipAt(dock.x - 12, dock.z);
    const closings = [];
    const drops = [];
    let health = totalHealth(s.ship.parts);
    const tick = (back, speed) => {
      s.ship.pos.set(dock.x - back, dock.y, dock.z);
      s.ship.vel.set(speed, 0, 0);
      step(s);
      closings.push(closing(s.ship, dock)?.speed ?? null);
      const now = totalHealth(s.ship.parts);
      if (now < health) drops.push(health - now);
      health = now;
    };
    tick(5, 5);
    for (let i = 0; i < clearTicks; i++) tick(12, 0);
    tick(5, 7);
    const [first, ...clear] = closings;
    const second = clear.pop();
    assert.ok(first > 3 && second > first, `closings ${first} then ${second}`);
    assert.ok(
      clear.every((c) => c === null),
      "clear of the dock between the contacts",
    );
    return { first, second, drops, lost: 400 - health };
  };
  const one = run(REARM_TICKS - 1);
  assert.deepEqual(one.drops, [loss(one.first), loss(one.second) - loss(one.first)]);
  assert.equal(one.lost, loss(one.second));
  const two = run(REARM_TICKS);
  assert.deepEqual(two.drops, [loss(two.first), loss(two.second)]);
  assert.equal(two.lost, loss(two.first) + loss(two.second));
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

// Pinned on purpose: an episode lasts while the ship sits in the berth, and one
// opened by mooring never strikes. So a ship that casts off, stays in the
// berth and rams the dock side-on takes nothing from the dock. This protects
// the departure from spawn; change it only together with the berth geometry.
test("an episode opened by mooring holds, without strikes, while the ship stays in the berth", () => {
  const ram = (prior) => {
    const s = createState();
    if (prior === "moor") {
      s.ship.pos.set(dock.x, dock.y, dock.z);
      assert.ok(moor(s));
      unmoor(s);
    }
    if (prior === "slow touch") {
      s.ship.pos.set(dock.x, dock.y, dock.z - 2.6);
      for (let i = 0; i < 20; i++) {
        s.ship.vel.set(0, 0, 0.3);
        step(s);
      }
    }
    // Back off sideways to 3.9 m (inside the 4 m berth) and wait 2 s.
    for (let i = 0; i < 120; i++) {
      s.ship.pos.set(dock.x, dock.y, dock.z - 3.9);
      s.ship.vel.set(0, 0, 0);
      s.ship.altitude = dock.y;
      step(s);
    }
    const episode = s.ship.dockContact && { ...s.ship.dockContact };
    let peak = 0;
    for (let i = 0; i < 30; i++) {
      s.ship.vel.set(0, 0, 5);
      s.ship.altitude = dock.y;
      step(s);
      peak = Math.max(peak, closing(s.ship, dock)?.speed ?? 0);
    }
    return { episode, peak, lost: 400 - totalHealth(s.ship.parts) };
  };
  const moored = ram("moor");
  assert.deepEqual(moored.episode, { dock: 0, clear: 0, struck: 0, berthed: true });
  assert.ok(moored.peak > 4, `peak ${moored.peak}`);
  assert.equal(moored.lost, 0);
  // Without a mooring the same ram strikes, even inside an open episode.
  const fresh = ram("none");
  assert.equal(fresh.episode, null);
  assert.equal(fresh.lost, loss(fresh.peak));
  const touched = ram("slow touch");
  assert.equal(touched.episode.berthed, false);
  assert.equal(touched.lost, loss(touched.peak));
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
  assert.deepEqual(Object.keys(episode).sort(), ["berthed", "clear", "dock", "struck"]);
});

test("a non-finite ship pose or velocity touches no dock", () => {
  // The mooring check calls such a ship "invalid"; the dock sensor must not
  // turn it into a contact, or a NaN closing speed into a strike.
  const cases = [
    ["x NaN", (s) => s.ship.pos.setX(Number.NaN)],
    ["y NaN", (s) => s.ship.pos.setY(Number.NaN)],
    ["z Infinity", (s) => s.ship.pos.setZ(Number.POSITIVE_INFINITY)],
    ["vel NaN", (s) => s.ship.vel.set(Number.NaN, 0, 0)],
    ["vel Infinity", (s) => s.ship.vel.set(0, 0, Number.NEGATIVE_INFINITY)],
    [
      "yaw NaN",
      (s) => {
        s.ship.yaw = Number.NaN;
      },
    ],
    [
      "bank NaN",
      (s) => {
        s.ship.bank = Number.NaN;
      },
    ],
  ];
  for (const [label, spoil] of cases) {
    const s = shipAt(dock.x, dock.z, [0.5, 0, 0]);
    spoil(s);
    assert.equal(dockContact(s.ship), null, label);
  }
});
