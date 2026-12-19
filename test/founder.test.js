import assert from "node:assert/strict";
import test from "node:test";
import { FOUNDER_DELAY, FOUNDER_SINK, founderLabel, RECOVERED_SHOW } from "../src/founder.js";
import { cell, example, lookout, piece, supported } from "../src/hull.js";
import { mooringButton, mooringPrompt } from "../src/moor-prompt.js";
import { dockPost } from "../src/mooring-layout.js";
import { damage, starter } from "../src/parts.js";
import {
  ALTITUDE_FLOOR,
  attach,
  climbLadder,
  createState,
  DT,
  deckLocal,
  install,
  moor,
  mooringCheck,
  setAltitudeTarget,
  step,
  toggleHelm,
  unmoor,
} from "../src/sim.js";
import { dockLanding, docks, groundAt } from "../src/terrain.js";
import { Vector3 } from "../vendor/three.core.min.js";

// A ship whose root part (the starter's hull, a custom hull's root keel) reaches
// 0 health founders: it answers no control, loses all lift and falls. After
// FOUNDER_DELAY seconds, or once it reaches the altitude floor, it is recovered
// at the last dock it moored at, moored and fully repaired. Runs are
// deterministic and go through createState, step and the public actions.

const HULLS = { starter, custom: () => example(true) };
const DELAY_TICKS = Math.round(FOUNDER_DELAY / DT);

const finite = (v) => [v.x, v.y, v.z].every(Number.isFinite);

// The dock berth moor() writes at a dock's point: the held position, kind
// "dock" and the top of the dock's post the rope ties to.
function berth(dock) {
  const post = dockPost(docks.indexOf(dock));
  const anchor = { x: post.x, y: post.y + post.height, z: post.z };
  return { x: dock.x, y: dock.y, z: dock.z, kind: "dock", anchor };
}

// Every number reachable from `value` is finite.
function assertFinite(value, label, path = "state") {
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value), `${label}: ${path} is ${value}`);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) assertFinite(child, label, `${path}.${key}`);
}

// A fresh state rebuilt from the plain JSON of `s`, as a save or a network
// snapshot would carry it.
function revive(s) {
  const json = JSON.parse(JSON.stringify(s));
  const copy = createState();
  copy.time = json.time;
  copy.piloting = json.piloting;
  for (const side of ["ship", "player"]) {
    for (const [key, value] of Object.entries(json[side])) {
      const into = copy[side][key];
      if (into instanceof Vector3) into.set(value.x, value.y, value.z);
      else copy[side][key] = value;
    }
  }
  return copy;
}

// Cast off from the home berth and climb away at full thrust with the pilot at
// the helm, out over open air.
function underway(parts = starter()) {
  const s = createState();
  install(s, parts, true);
  assert.ok(moor(s));
  unmoor(s);
  toggleHelm(s);
  for (let i = 0; i < 150; i++) step(s, { thrust: 1, lift: 1 });
  assert.equal(groundAt(s.ship.pos.x, s.ship.pos.z), null, "over open air");
  assert.equal(s.ship.foundered, null);
  return s;
}

// Take the root to 0 health and run the tick that founders the ship.
function sink(s) {
  damage(s.ship.parts, { part: "hull", speed: 40 });
  assert.equal(s.ship.parts.hull.health, 0);
  step(s);
  assert.ok(s.ship.foundered, "the ship founders");
}

// Step until the ship is recovered; returns the ticks that took.
function untilRecovered(s, input = {}) {
  let ticks = 0;
  while (s.ship.foundered) {
    step(s, input);
    ticks++;
    assert.ok(ticks <= DELAY_TICKS, "recovered within the delay");
  }
  return ticks;
}

const stationOf = (s) => deckLocal(s.ship, s.player.pos);

test("founderLabel names a foundered ship and, for a while, a recovered one", () => {
  const ship = { foundered: null, recoveredAt: null };
  assert.equal(founderLabel(ship, 5), null);
  assert.equal(
    founderLabel({ ...ship, foundered: { since: 1, dock: 0 } }, 5),
    "Hull lost · sinking",
  );
  const recovered = { ...ship, recoveredAt: 10 };
  assert.equal(founderLabel(recovered, 10), "Recovered at the dock · ship repaired");
  assert.equal(
    founderLabel(recovered, 10 + RECOVERED_SHOW - DT),
    "Recovered at the dock · ship repaired",
  );
  assert.equal(founderLabel(recovered, 10 + RECOVERED_SHOW), null);
  for (const bad of [Number.NaN, undefined, "10"])
    assert.equal(founderLabel({ ...ship, recoveredAt: bad }, 10), null);
});

for (const [name, build] of Object.entries(HULLS)) {
  test(`${name}: direct damage founders the ship on that tick, exactly once`, () => {
    const s = underway(build());
    damage(s.ship.parts, { part: "hull", speed: 40 });
    step(s);
    assert.deepEqual(s.ship.foundered, { since: s.time, dock: 0 });
    assert.equal(s.piloting, false, "the pilot is put off the helm");
    assert.ok(Object.hasOwn(s.ship.parts, "hull"), "the root stays fitted");
    const record = s.ship.foundered;
    let founders = 1;
    let was = record;
    let ticks = 0;
    while (s.ship.foundered) {
      step(s, { thrust: 1, lift: 1 });
      assert.ok(++ticks <= DELAY_TICKS, `still foundered after ${ticks} ticks`);
      if (s.ship.foundered && s.ship.foundered !== was) founders++;
      was = s.ship.foundered;
      if (s.ship.foundered) assert.deepEqual(s.ship.foundered, record);
    }
    assert.equal(founders, 1);
  });

  // Drop the ship onto the practice island's top again and again until a strike
  // takes the root to zero.
  test(`${name}: island strikes founder the ship on the tick the root reaches zero`, () => {
    const s = createState();
    install(s, build(), true);
    let foundAt = null;
    let zeroAt = null;
    let strikes = 0;
    for (let tick = 0; tick < 1200 && !s.ship.foundered; tick++) {
      if (tick % 20 === 0) {
        s.ship.pos.set(1, 2.5, 12);
        s.ship.vel.set(0, -9, 0);
        s.ship.altitude = 2.5;
        s.ship.yaw = 0;
        s.ship.bank = 0;
      }
      const before = s.ship.parts.hull.health;
      step(s);
      if (s.ship.parts.hull.health < before) strikes++;
      if (zeroAt === null && s.ship.parts.hull.health === 0) zeroAt = tick;
      if (s.ship.foundered) foundAt = tick;
    }
    assert.ok(strikes > 1, `${strikes} strikes`);
    assert.notEqual(zeroAt, null, "the root reaches zero");
    assert.equal(foundAt, zeroAt);
    assert.equal(s.ship.impact?.part, "hull");
    const { since } = s.ship.foundered;
    let founders = 1;
    let ticks = 0;
    while (s.ship.foundered) {
      const was = s.ship.foundered;
      step(s);
      assert.ok(++ticks <= DELAY_TICKS, `still foundered after ${ticks} ticks`);
      if (s.ship.foundered && s.ship.foundered !== was) founders++;
    }
    assert.equal(founders, 1);
    assert.equal(s.ship.recoveredAt > since, true);
  });
}

// Full thrust, steer and lift, the helm, the hold and the moor key all do
// nothing: the run matches one with no input at all. That holds even for a
// restored state that still claims the helm.
test("a foundered ship answers no control", () => {
  for (const claim of [false, true]) {
    const a = underway();
    sink(a);
    const b = revive(a);
    a.piloting = claim;
    b.piloting = claim;
    for (let i = 0; i < 120; i++) {
      toggleHelm(a);
      setAltitudeTarget(a, 8);
      assert.equal(moor(a), false);
      step(a, { thrust: 1, steer: 1, lift: 1 });
      step(b, {});
      assert.equal(JSON.stringify(a), JSON.stringify(b), `claim ${claim}, tick ${i}`);
    }
    assert.ok(a.ship.foundered, "still foundered");
    assert.equal(a.ship.altitudeTarget, null);
  }
});

// The sail drives nothing, so a tailwind adds no speed, but a crosswind still
// pushes the ship sideways.
test("wind still drifts a foundered ship sideways", () => {
  const calm = underway();
  sink(calm);
  const tail = revive(calm);
  const cross = revive(calm);
  tail.ship.wind.set(8, 0, 0);
  cross.ship.wind.set(0, 0, 8);
  for (let i = 0; i < 120; i++) for (const s of [calm, tail, cross]) step(s);
  assert.ok(Math.abs(calm.ship.yaw) < 1e-9, "heading along +x");
  assert.equal(tail.ship.pos.x, calm.ship.pos.x);
  const drift = cross.ship.pos.z - calm.ship.pos.z;
  assert.ok(drift > 0.1, `drift ${drift}`);
});

// The lift path takes FOUNDER_SINK off the altitude every tick, so the hull
// goes down on every tick until the floor, then the ship comes back.
test("a foundered ship falls every tick to the altitude floor, then is recovered", () => {
  const s = underway();
  sink(s);
  const height = s.ship.pos.y;
  let altitude = s.ship.altitude;
  let y = height;
  let reachedAt = null;
  let tick = 0;
  while (s.ship.foundered) {
    const floored = s.ship.pos.y <= ALTITUDE_FLOOR;
    step(s);
    tick++;
    assert.ok(tick <= DELAY_TICKS, `still foundered after ${tick} ticks`);
    if (floored) {
      reachedAt = tick;
      break;
    }
    assert.ok(s.ship.foundered, `tick ${tick}: recovered before the floor at y ${s.ship.pos.y}`);
    assert.ok(s.ship.pos.y < y, `tick ${tick}: rose from ${y} to ${s.ship.pos.y}`);
    const expected = Math.max(ALTITUDE_FLOOR, altitude - FOUNDER_SINK * DT);
    assert.ok(Math.abs(s.ship.altitude - expected) < 1e-9, `tick ${tick}: altitude`);
    altitude = s.ship.altitude;
    y = s.ship.pos.y;
  }
  assert.equal(s.ship.foundered, null, "recovered on the tick after reaching the floor");
  assert.ok(reachedAt < DELAY_TICKS, "the floor comes before the delay");
  const fall = (height - ALTITUDE_FLOOR) / FOUNDER_SINK;
  assert.ok(
    reachedAt * DT < fall + 1,
    `took ${reachedAt * DT} s to fall ${height - ALTITUDE_FLOOR} m`,
  );
});

// The founder rule is health 0, not "low": a root at 1 keeps the ship flying.
test("a root at health 1 keeps flying; at 0 the ship founders", () => {
  const s = underway();
  s.ship.parts.hull.health = 1;
  const altitude = s.ship.altitude;
  for (let tick = 1; tick <= 300; tick++) {
    step(s);
    assert.equal(s.ship.foundered, null, `tick ${tick}: foundered at health 1`);
  }
  assert.equal(s.ship.altitude, altitude, "the hold altitude is kept");
  assert.ok(Math.abs(s.ship.pos.y - altitude) < 0.5, `afloat at y ${s.ship.pos.y}`);
  s.ship.parts.hull.health = 0;
  step(s);
  assert.ok(s.ship.foundered, "founders at 0");
});

// The fall in numbers, independent of FOUNDER_SINK: from the home berth the
// ship takes 178 ticks (about 3 s) to reach the floor and be recovered, and once
// the hover spring has caught up the hull falls at about 5 m/s.
test("a ship that founders in its berth falls at about 5 m/s and is back in about 3 s", () => {
  const s = createState();
  assert.ok(moor(s));
  damage(s.ship.parts, { part: "hull", speed: 40 });
  step(s);
  assert.ok(s.ship.foundered);
  const heights = [s.ship.pos.y];
  let ticks = 0;
  while (s.ship.foundered) {
    step(s);
    assert.ok(++ticks <= DELAY_TICKS, `still foundered after ${ticks} ticks`);
    heights.push(s.ship.pos.y);
  }
  assert.ok(ticks >= 172 && ticks <= 184, `recovered after ${ticks} ticks`);
  const speed = (heights[60] - heights[120]) / (60 * DT);
  assert.ok(speed > 4.5 && speed < 6.5, `fell at ${speed} m/s`);
});

// A foundered ship has no hover bob: the bob is the only term that reads the
// clock, so two wrecks that differ only in the time move identically.
test("a foundered ship's height has no bob", () => {
  const a = underway();
  sink(a);
  const b = revive(a);
  b.time += 0.5;
  b.ship.foundered.since += 0.5;
  for (let tick = 1; tick <= 120; tick++) {
    step(a);
    step(b);
    assert.ok(a.ship.foundered && b.ship.foundered, `tick ${tick}: still foundered`);
    const want = [...a.ship.pos.toArray(), ...a.ship.vel.toArray()];
    const got = [...b.ship.pos.toArray(), ...b.ship.vel.toArray()];
    for (const [k, v] of got.entries()) assert.ok(Object.is(v, want[k]), `tick ${tick}: ${k}`);
  }
});

// Landing on an island top it stays there, foundered, to the exact tick of
// the delay.
test("a ship that founders over an island stays on it until the delay ends", () => {
  const s = createState();
  s.ship.pos.set(1, 2.5, 12);
  s.ship.altitude = 2.5;
  for (let i = 0; i < 5; i++) step(s);
  s.ship.parts.hull.health = 0;
  step(s);
  const { since } = s.ship.foundered;
  for (let tick = 1; tick < DELAY_TICKS; tick++) {
    step(s);
    assert.ok(s.ship.foundered, `tick ${tick}: recovered early`);
    assert.ok(s.ship.pos.y > -0.5, `tick ${tick}: fell through the island at ${s.ship.pos.y}`);
  }
  step(s);
  assert.equal(s.ship.foundered, null);
  assert.equal(s.ship.recoveredAt, s.time);
  assert.ok(Math.abs(s.time - since - FOUNDER_DELAY) < 1e-9);
});

// A recovered ship is the current design, fully repaired and moored in the
// berth of its last dock: as the yard's Repair all and a fresh berth leave it.
// The skiff carries a power store and a fuel tank, both run low before the
// founder, and sheds a tile just before the recovery, so on the last foundered
// tick the stores are low and a debris body is still falling.
test("recovery moors the ship at its last dock, repaired, refilled and cleared", () => {
  const ENGINE = "p-2_2_0"; // the skiff's starboard engine, shed before the founder
  const LATE = cell(3, 1); // the bow's starboard tile, shed during the fall
  const parts = example(false);
  parts[cell(0, 2)] = piece("power", 0, 2);
  parts[cell(0, -2)] = piece("fuel", 0, -2);
  const s = underway(parts);
  assert.ok(s.ship.maxPower > 0 && s.ship.maxFuel > 0, "a power store and a fuel tank");
  s.ship.power = 50;
  s.ship.fuel = 40;
  s.ship.parts[ENGINE].health = 0;
  s.ship.parts[cell(0, 1)].health = 30;
  step(s);
  assert.equal(Object.hasOwn(s.ship.parts, ENGINE), false);
  setAltitudeTarget(s, 3);
  sink(s);
  const ticks = untilRecovered(revive(s));
  for (let i = 0; i < ticks - 3; i++) step(s);
  s.ship.parts[LATE].health = 0;
  step(s);
  step(s);
  assert.ok(s.ship.foundered, "the last foundered tick");
  assert.ok(s.ship.debris.length > 0, "a debris body is still falling");
  assert.ok(s.ship.power <= 50 && s.ship.fuel <= 40, "the stores are still low");
  step(s);
  const { ship } = s;
  assert.equal(ship.foundered, null, "recovered");
  const dock = docks[0];
  assert.deepEqual(ship.pos.toArray(), [dock.x, dock.y, dock.z]);
  assert.deepEqual(ship.moored, berth(dock));
  assert.deepEqual(ship.vel.toArray(), [0, 0, 0]);
  for (const field of ["yaw", "turn", "bank", "rollRate", "drive", "trialTime"])
    assert.equal(ship[field], 0, field);
  assert.equal(ship.altitude, dock.y);
  assert.equal(ship.altitudeTarget, null);
  for (const [id, part] of Object.entries(ship.parts)) assert.equal(part.health, 100, id);
  for (const id of [ENGINE, LATE])
    assert.equal(Object.hasOwn(ship.parts, id), false, `${id}: a part that broke away stays lost`);
  assert.deepEqual(ship.debris, []);
  assert.equal(ship.impact, null);
  assert.equal(ship.maxPower, 1000);
  assert.equal(ship.maxFuel, 800);
  assert.equal(ship.power, ship.maxPower);
  assert.equal(ship.fuel, ship.maxFuel);
  assert.equal(ship.dockContact?.berthed, true);
  assert.equal(ship.lastDock, 0);
  assert.equal(founderLabel(ship, s.time), "Recovered at the dock · ship repaired");
});

test("a recovered ship can founder and be recovered again", () => {
  const s = underway();
  sink(s);
  untilRecovered(s);
  const first = s.ship.recoveredAt;
  unmoor(s);
  toggleHelm(s);
  assert.equal(s.piloting, true, "the pilot takes the helm again");
  for (let i = 0; i < 150; i++) step(s, { thrust: 1, lift: 1 });
  assert.equal(s.ship.foundered, null);
  sink(s);
  assert.equal(s.ship.foundered.since, s.time);
  untilRecovered(s);
  assert.ok(s.ship.recoveredAt > first);
  assert.ok(s.ship.moored);
});

// Moor at the far dock, cast off and founder: the ship comes back there.
test("a founder recovers at the dock the ship last moored at", () => {
  const far = docks[1];
  const s = createState();
  assert.equal(s.ship.lastDock, 0);
  s.ship.pos.set(far.x, far.y, far.z);
  assert.ok(moor(s));
  assert.equal(s.ship.lastDock, 1);
  unmoor(s);
  toggleHelm(s);
  for (let i = 0; i < 60; i++) step(s, { thrust: 1, lift: 1 });
  sink(s);
  assert.equal(s.ship.foundered.dock, 1);
  untilRecovered(s);
  assert.deepEqual(s.ship.pos.toArray(), [far.x, far.y, far.z]);
  assert.deepEqual(s.ship.moored, berth(far));
  assert.equal(s.ship.lastDock, 1);
});

// Moored at home with the pilot at the helm and the cast-off armed: the next
// thrust would cast off.
function armedAtBerth() {
  const s = createState();
  assert.ok(moor(s));
  toggleHelm(s);
  assert.equal(s.ship.castOffArmed, true);
  return s;
}

// A ship that founders in its berth is still inside the mooring limits, yet
// moor() refuses it, so the shared check must refuse it too and the screen
// must not offer to moor it, even for a restored state that claims the helm.
test("the mooring check refuses a foundered ship and the screen offers no moor", () => {
  const s = createState();
  assert.ok(moor(s));
  unmoor(s);
  damage(s.ship.parts, { part: "hull", speed: 40 });
  step(s);
  assert.ok(s.ship.foundered);
  const check = mooringCheck(s);
  assert.equal(check.reason, "foundered");
  assert.equal(check.ok, false);
  assert.equal(check.dock, 0, "the geometry is still reported");
  assert.equal(moor(s), false);
  for (const piloting of [false, true]) {
    for (const touch of [false, true])
      assert.equal(mooringPrompt({ piloting, ship: s.ship }, check, touch), null);
    assert.equal(mooringButton({ piloting }, check), null);
  }
});

// The root reaches 0 at the berth while the pilot holds thrust with the
// cast-off armed: the ship founders, and the helm does not cast it off. Nor
// does a restored state that is foundered yet still moored and piloted, even
// with the root at full health.
test("the helm never casts off a foundered ship", () => {
  const s = armedAtBerth();
  damage(s.ship.parts, { part: "hull", speed: 40 });
  step(s, { thrust: 1, lift: 1 });
  assert.ok(s.ship.foundered);
  assert.equal(s.ship.trialRunning, false, "no cast-off on the founder tick");
  assert.equal(s.ship.trialTime, 0);

  const restored = armedAtBerth();
  restored.ship.foundered = { since: 0, dock: 0 };
  step(restored, { thrust: 1, lift: 1 });
  assert.ok(restored.ship.moored, "a foundered, moored ship is not cast off");
  assert.equal(restored.ship.trialRunning, false);
});

// Holding thrust and lift from flight, through the founder and the recovery:
// the recovered berth is a fresh one, so the held keys do not cast it off.
test("a pilot holding thrust through a founder and recovery stays moored", () => {
  const s = underway();
  const held = { thrust: 1, lift: 1 };
  damage(s.ship.parts, { part: "hull", speed: 40 });
  step(s, held);
  assert.ok(s.ship.foundered);
  untilRecovered(s, held);
  const dock = docks[0];
  assert.deepEqual(s.ship.moored, berth(dock));
  assert.equal(s.ship.castOffArmed, false);
  assert.deepEqual(s.ship.dockContact, { dock: 0, clear: 0, struck: 0, berthed: true });
  assert.equal(s.piloting, false);
  step(s, held);
  assert.deepEqual(s.ship.moored, berth(dock), "first tick after");
  assert.equal(s.ship.trialRunning, false);
  for (let i = 0; i < 60; i++) step(s, held);
  assert.ok(s.ship.moored, "still moored a second later");
});

// The pilot is put off the helm but stays on deck as the ship falls, and comes
// back aboard at the helm station: the starter's, or a custom hull's helm tile.
for (const [name, build] of Object.entries(HULLS)) {
  test(`${name}: the pilot rides the fall on deck and is recovered at the helm station`, () => {
    const fresh = createState();
    install(fresh, build(), true);
    const helm = stationOf(fresh); // where a player not at the helm stands by it
    const s = underway(build());
    sink(s);
    assert.equal(s.piloting, false);
    let ticks = 0;
    while (s.ship.foundered) {
      step(s);
      assert.ok(++ticks <= DELAY_TICKS, `still foundered after ${ticks} ticks`);
      if (!s.ship.foundered) break;
      assert.ok(s.player.grounded && !s.player.onIsland, "on deck");
      assert.ok(Math.abs(stationOf(s).y) < 1e-6, "feet on the deck");
    }
    assert.ok(s.player.grounded && !s.player.onIsland);
    assert.equal(s.player.rope, null);
    assert.equal(s.player.climb, null);
    const back = stationOf(s);
    assert.ok(back.distanceTo(helm) < 1e-9, `back at ${back.toArray()}, helm ${helm.toArray()}`);
    assert.equal(s.piloting, false);
    toggleHelm(s);
    assert.equal(s.piloting, true);
  });
}

// A player who went ashore before the founder is left where they stand.
test("a player ashore stays where they are", () => {
  const s = underway();
  const landing = dockLanding(docks[0]);
  s.player.pos.set(landing.x, landing.y, landing.z);
  s.player.vel.set(0, 0, 0);
  s.player.onIsland = true;
  s.player.grounded = true;
  s.piloting = false;
  for (let i = 0; i < 10; i++) step(s);
  const ashore = s.player.pos.clone();
  sink(s);
  untilRecovered(s);
  step(s);
  assert.ok(s.player.onIsland && s.player.grounded);
  assert.ok(s.player.pos.distanceTo(ashore) < 1e-9, `moved to ${s.player.pos.toArray()}`);
});

// In the air beside the ship (jumped off, or on a rope) at the recovery: the
// rope ends, the recovery leaves the player's pose alone and the deep-fall rule
// sets them down; they stand again with every value finite.
for (const how of ["falling", "rope"]) {
  test(`a player ${how === "rope" ? "on a rope" : "falling"} is left to the deep-fall rule`, () => {
    const s = underway();
    sink(s);
    const ticks = untilRecovered(revive(s));
    for (let i = 0; i < ticks - 3; i++) step(s);
    const { player, ship } = s;
    player.pos.set(ship.pos.x, ship.pos.y, ship.pos.z + 8);
    player.vel.set(0, 0, 0);
    player.grounded = false;
    assert.equal(groundAt(player.pos.x, player.pos.z), null, "open air under the player");
    if (how === "rope") {
      attach(s, { local: new Vector3(0, 0, 0), part: "hull" });
      assert.ok(player.rope);
    }
    let left = 0;
    while (ship.foundered) {
      const pose = player.pos.clone();
      step(s);
      assert.ok(++left <= DELAY_TICKS, `still foundered after ${left} ticks`);
      assert.equal(player.grounded, false, "still in the air");
      if (how === "falling")
        assert.ok(player.pos.distanceTo(pose) < 1, "only normal physics moved them");
    }
    assert.equal(player.rope, null);
    assert.equal(player.climb, null);
    let stood = false;
    for (let i = 0; i < 600 && !stood; i++) {
      step(s);
      assert.ok(finite(player.pos) && finite(player.vel), `tick ${i}: not finite`);
      stood = player.grounded;
    }
    assert.ok(stood, "the player stands again");
  });
}

// A rope fixed to an island names no ship part, so the recovery leaves it and
// the player hanging on it alone, as it leaves a player ashore. The anchor is
// under island 3, 20 m from the home berth.
test("a player on a rope to an island keeps it through the recovery", () => {
  const ISLAND = { x: 30, y: -6, z: 26 };
  const s = underway();
  sink(s);
  const ticks = untilRecovered(revive(s));
  const { player, ship } = s;
  player.pos.set(ISLAND.x, ISLAND.y - 3, ISLAND.z);
  player.vel.set(0, 0, 0);
  player.grounded = false;
  player.onIsland = false;
  s.piloting = false;
  attach(s, { fixed: ISLAND });
  assert.deepEqual(player.rope?.index, { fixed: ISLAND }, "roped to the island");
  for (let i = 0; i < ticks - 1; i++) step(s);
  assert.ok(ship.foundered, "the last foundered tick");
  const rope = structuredClone(player.rope);
  const pose = player.pos.clone();
  step(s);
  assert.equal(ship.foundered, null, "recovered");
  // The step itself still counts the rope's pull timer down.
  assert.deepEqual(player.rope?.index, rope.index, "the rope is kept");
  assert.equal(player.rope.length, rope.length, "at its length");
  assert.ok(player.pos.distanceTo(pose) < 0.01, `moved ${player.pos.distanceTo(pose)} m`);
  for (let i = 0; i < 120; i++) step(s);
  assert.ok(player.rope, "still on the rope two seconds later");
  const reach = player.pos.distanceTo(new Vector3(ISLAND.x, ISLAND.y, ISLAND.z));
  assert.ok(reach < player.rope.length + 1, `${reach} m from the anchor`);
  assert.ok(!player.grounded, "not put on the deck");
});

// A player standing on the deck is aboard whatever they hold: the recovery ends
// a rope to an island and stands them on the deck at the dock, as it does for a
// player without one. The ship founders resting on island 2, so it is back when
// the delay ends, and the rope is slack throughout.
const onDeck = (s) =>
  Math.abs(stationOf(s).y) < 0.01 && supported(s.ship.parts, stationOf(s).x, stationOf(s).z);
const ABOARD_HULLS = {
  starter,
  custom: () => example(true),
  "custom without a helm": () => {
    const parts = example(true);
    delete parts[cell(-2, 0)];
    return parts;
  },
};
for (const [name, parts] of Object.entries(ABOARD_HULLS)) {
  test(`a player aboard loses a rope to an island at the recovery (${name})`, () => {
    const s = createState();
    install(s, parts(), true);
    assert.ok(moor(s));
    unmoor(s);
    const { player, ship } = s;
    ship.pos.set(30, 5, -30);
    ship.altitude = 5;
    ship.vel.set(0, 0, 0);
    player.pos.copy(ship.pos);
    player.vel.set(0, 0, 0);
    player.grounded = true;
    player.onIsland = false;
    for (let i = 0; i < 30; i++) step(s);
    assert.ok(onDeck(s) && player.grounded && !player.onIsland, "standing on the deck");
    assert.notEqual(groundAt(ship.pos.x, ship.pos.z), null, "the ship is over an island");
    const fixed = { x: player.pos.x, y: player.pos.y + 5, z: player.pos.z };
    player.rope = { index: { fixed }, length: 25, pull: 0 };
    ship.parts.hull.health = 0;
    step(s);
    assert.ok(ship.foundered, "the ship founders");
    let ticks = 1;
    while (ship.foundered) {
      assert.ok(player.grounded && !player.onIsland && player.rope, "aboard on the rope");
      step(s);
      assert.ok(++ticks <= DELAY_TICKS + 1, `still foundered after ${ticks} ticks`);
    }
    assert.ok(ship.moored, "moored at the dock");
    assert.equal(player.rope, null, "the rope ends");
    assert.ok(player.grounded && !player.onIsland, "aboard");
    assert.ok(onDeck(s), `off the deck at ${stationOf(s).toArray()}`);
    for (let i = 0; i < 120; i++) step(s);
    assert.equal(player.rope, null, "no rope two seconds later");
    assert.ok(player.grounded && onDeck(s), `off the deck at ${stationOf(s).toArray()}`);
  });
}

// A rope that a restored state carries in a broken shape names no fixed anchor,
// so the recovery ends it like a rope to the ship, without throwing, whether the
// player is aboard or in the air beside the ship.
test("a corrupt rope ends at the recovery without throwing", () => {
  const BAD_ROPES = [
    true,
    "x",
    {},
    { index: null },
    { index: "x", length: 3 },
    { index: { fixed: null }, length: 3 },
    { index: { fixed: { x: Number.NaN, y: 0, z: 0 } }, length: 3, pull: 0 },
  ];
  for (const bad of BAD_ROPES) {
    for (const where of ["aboard", "in the air"]) {
      const label = `${JSON.stringify(bad)} ${where}`;
      const s = underway();
      sink(s);
      const ticks = untilRecovered(revive(s));
      for (let i = 0; i < ticks - 1; i++) step(s);
      if (where === "in the air") {
        s.player.pos.set(s.ship.pos.x, s.ship.pos.y, s.ship.pos.z + 8);
        s.player.vel.set(0, 0, 0);
        s.player.grounded = false;
      }
      s.player.rope = bad;
      assert.doesNotThrow(() => step(s), `${label}: step threw`);
      assert.equal(s.ship.foundered, null, `${label}: recovered`);
      assert.equal(s.player.rope, null, `${label}: the rope ends`);
      assertFinite(s, label);
    }
  }
});

test("a player on a ladder is recovered aboard with the climb ended", () => {
  const s = createState();
  install(s, lookout(), true);
  s.player.pos.set(2, 0, 1); // at the foot of the lookout ladder
  climbLadder(s);
  assert.ok(s.player.climb, "the ladder is in reach");
  for (let i = 0; i < 10; i++) step(s);
  sink(s);
  let climbing = 0;
  let ticks = 0;
  while (s.ship.foundered) {
    if (s.player.climb) climbing++;
    step(s);
    assert.ok(++ticks <= DELAY_TICKS, `still foundered after ${ticks} ticks`);
  }
  assert.ok(climbing > 0, "still on the ladder while foundered");
  assert.equal(s.player.climb, null);
  assert.ok(s.player.grounded && !s.player.onIsland, "aboard");
  assert.ok(Math.abs(stationOf(s).y) < 1e-6, "feet on the deck");
});

// A player still on a ladder at the recovery tick is aboard: the climb ends and
// they stand at the helm station, or on the deck square nearest the ladder's
// foot on a hull without a helm, and lose any rope. The climb starts 10 ticks
// before the recovery, so it is under way on that tick (a whole climb takes 63).
// No action can put a player on a ladder with a rope (nearbyLadder refuses a
// player on a rope, attach refuses a climber), so the rope fixed under island 3
// is set by hand on the last foundered tick.
const LADDER_FOOT = new Vector3(2, 0, 1);
const LADDER_HULLS = {
  lookout: { build: lookout, station: (fresh) => stationOf(fresh) },
  "lookout without a helm": {
    build: () => {
      const parts = lookout();
      delete parts[cell(-2, 0)];
      return parts;
    },
    station: () => LADDER_FOOT,
  },
};
for (const [name, { build, station }] of Object.entries(LADDER_HULLS)) {
  for (const roped of [false, true]) {
    const what = roped ? "loses a rope to an island and is put aboard" : "is put aboard";
    test(`a player mid-climb at the recovery ${what} (${name})`, () => {
      const fresh = createState();
      install(fresh, build(), true);
      const want = station(fresh);
      const s = createState();
      install(s, build(), true);
      s.player.pos.copy(LADDER_FOOT);
      sink(s);
      const ticks = untilRecovered(revive(s));
      for (let i = 0; i < ticks - 10; i++) step(s);
      assert.ok(s.player.grounded && onDeck(s), "standing on the deck at the ladder");
      climbLadder(s);
      assert.ok(s.player.climb, "the ladder is in reach");
      for (let i = 0; i < 9; i++) step(s);
      assert.ok(s.ship.foundered, "the last foundered tick");
      assert.ok(s.player.climb && !s.player.grounded, "still on the ladder");
      if (roped) s.player.rope = { index: { fixed: { x: 30, y: -6, z: 26 } }, length: 25, pull: 0 };
      step(s);
      assert.equal(s.ship.foundered, null, "recovered");
      assert.equal(s.player.climb, null, "the climb ends");
      assert.equal(s.player.rope, null, "no rope");
      assert.ok(s.player.grounded && !s.player.onIsland, "aboard");
      const at = stationOf(s);
      assert.ok(at.distanceTo(want) < 1e-9, `at ${at.toArray()}, want ${want.toArray()}`);
      for (let i = 0; i < 120; i++) step(s);
      assert.equal(s.player.rope, null, "no rope two seconds later");
      assert.ok(s.player.grounded && onDeck(s), `off the deck at ${stationOf(s).toArray()}`);
    });
  }
}

test("a founder run is finite every tick and deterministic", () => {
  const run = () => {
    const s = underway(example(true));
    s.ship.wind.set(3, 0, -2);
    sink(s);
    for (let i = 0; i < DELAY_TICKS + 120; i++) {
      step(s, { thrust: 1, steer: -0.4, lift: -1 });
      assertFinite(s, `tick ${i}`);
    }
    return JSON.stringify(s);
  };
  assert.equal(run(), run());
});

// A save or snapshot taken on the founder tick, mid-fall or one tick before the
// recovery continues exactly as the original.
test("a JSON round trip mid-founder continues identically", () => {
  for (const at of [0, 60, null]) {
    const s = underway();
    s.ship.wind.set(2, 0, 4);
    sink(s);
    if (at === null) {
      const probe = revive(s);
      const ticks = untilRecovered(probe);
      for (let i = 0; i < ticks - 1; i++) step(s);
    } else for (let i = 0; i < at; i++) step(s);
    const copy = revive(s);
    for (let i = 0; i < DELAY_TICKS + 60; i++) {
      step(s, { thrust: 1 });
      step(copy, { thrust: 1 });
    }
    assert.equal(
      JSON.stringify(copy),
      JSON.stringify(s),
      `diverged after ${at ?? "the last founder tick"}`,
    );
    assert.equal(s.ship.foundered, null);
  }
});

// A save or a network snapshot can carry any value in ship.lastDock and
// ship.foundered.dock. Only an integer that is an own index of docks names a
// dock; anything else, the string "1" included, recovers at dock 0.
const BAD_DOCKS = ["__proto__", "length", "constructor", "1", 1.5, -1, 99, Number.NaN, null, {}];

// Founder with `value` in `field`, then step through the recovery.
function recoverWith(field, value) {
  const s = underway();
  if (field === "lastDock") {
    s.ship.lastDock = value;
    sink(s);
  } else {
    sink(s);
    s.ship.foundered.dock = value;
  }
  assert.doesNotThrow(() => untilRecovered(s), `${field} ${String(value)}: step threw`);
  return s;
}

for (const field of ["lastDock", "foundered.dock"]) {
  test(`a bad ${field} recovers at dock 0 and the state stays whole`, () => {
    const home = docks[0];
    for (const bad of BAD_DOCKS) {
      const label = `${field} ${typeof bad} ${String(bad)}`;
      const s = recoverWith(field, bad);
      assert.deepEqual(s.ship.moored, berth(home), label);
      assert.equal(s.ship.lastDock, 0, label);
      assertFinite(s, label);
      assert.ok(finite(s.ship.pos) && finite(s.player.pos), label);
      const copy = revive(s);
      for (let i = 0; i < 60; i++) {
        step(s, { thrust: 1 });
        step(copy, { thrust: 1 });
      }
      assert.equal(JSON.stringify(copy), JSON.stringify(s), `${label}: JSON round trip`);
    }
  });

  test(`a valid ${field} still recovers at its own dock`, () => {
    for (const index of [0, 1]) {
      const s = recoverWith(field, index);
      const dock = docks[index];
      assert.deepEqual(s.ship.moored, berth(dock), `dock ${index}`);
      assert.equal(s.ship.lastDock, index);
    }
  });
}

// The founder record a snapshot carries names a real dock: a bad lastDock is
// stored as dock 0, a valid one as itself.
test("founder stores the dock index the recovery will use", () => {
  for (const [value, want] of [...BAD_DOCKS.map((bad) => [bad, 0]), [0, 0], [1, 1]]) {
    const s = underway();
    s.ship.lastDock = value;
    sink(s);
    assert.equal(s.ship.foundered.dock, want, `lastDock ${typeof value} ${String(value)}`);
  }
});

// A corrupt founder record has no time to wait from, so it is due at once: the
// next tick recovers the ship at dock 0, even where it would never reach the
// altitude floor (resting on the practice island's top).
test("a corrupt founder record is recovered on the next tick", () => {
  const home = docks[0];
  for (const record of [true, {}, { since: Number.NaN }, { since: "x" }]) {
    for (const where of ["open air", "island top"]) {
      const label = `${JSON.stringify(record)} over ${where}`;
      const s = underway();
      s.ship.parts.hull.health = 0;
      if (where === "island top") {
        s.ship.pos.set(1, 2.5, 12);
        s.ship.vel.set(0, 0, 0);
        s.ship.altitude = 2.5;
        s.ship.yaw = 0;
      }
      s.ship.foundered = record;
      assert.doesNotThrow(() => step(s), `${label}: step threw`);
      assert.equal(s.ship.foundered, null, `${label}: not recovered`);
      assert.deepEqual(s.ship.moored, berth(home), label);
      assertFinite(s, label);
    }
  }
});

// A founder record whose since is later than state.time cannot be waited out
// (1e308 never would be), so it is due at once, like one without a finite since.
test("a founder record from the future is recovered within a tick", () => {
  const home = docks[0];
  const FUTURE = {
    "time + 1": (t) => t + 1,
    "time + 1e6": (t) => t + 1e6,
    1e308: () => 1e308,
    Infinity: () => Number.POSITIVE_INFINITY,
  };
  for (const [name, since] of Object.entries(FUTURE)) {
    for (const where of ["open air", "island top"]) {
      const label = `since ${name} over ${where}`;
      const s = underway();
      s.ship.parts.hull.health = 0;
      if (where === "island top") {
        s.ship.pos.set(1, 2.5, 12);
        s.ship.vel.set(0, 0, 0);
        s.ship.altitude = 2.5;
        s.ship.yaw = 0;
      }
      s.ship.foundered = { since: since(s.time), dock: 0 };
      const copy = revive(s);
      for (let i = 0; i < 2 && s.ship.foundered; i++) {
        step(s);
        step(copy);
      }
      assert.equal(s.ship.foundered, null, `${label}: not recovered`);
      assert.deepEqual(s.ship.moored, berth(home), label);
      assertFinite(s, label);
      for (let i = 0; i < 60; i++) {
        step(s, { thrust: 1 });
        step(copy, { thrust: 1 });
      }
      assert.equal(JSON.stringify(copy), JSON.stringify(s), `${label}: JSON round trip`);
    }
  }
});

// recoveryDue runs after the tick has added DT to state.time, so the edge of
// "from the future" is state.time + DT. A since up to that edge is waited out
// like a real founder (one tick later, as it starts one tick later); the next
// number above it is due at once. The ship rests on the practice island's top,
// where only the delay can bring it back.
function nextUp(x) {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  view.setBigUint64(0, view.getBigUint64(0) + 1n);
  return view.getFloat64(0);
}
test("a founder record at most one tick ahead waits the delay", () => {
  const EDGE = {
    "time + DT / 2": { since: (t) => t + DT / 2, ticks: DELAY_TICKS },
    "time + DT": { since: (t) => t + DT, ticks: DELAY_TICKS + 1 },
    "just above time + DT": { since: (t) => nextUp(t + DT), ticks: 1 },
  };
  for (const [name, { since, ticks }] of Object.entries(EDGE)) {
    const s = underway();
    s.ship.parts.hull.health = 0;
    s.ship.pos.set(1, 2.5, 12);
    s.ship.vel.set(0, 0, 0);
    s.ship.altitude = 2.5;
    s.ship.yaw = 0;
    s.ship.foundered = { since: since(s.time), dock: 0 };
    let n = 0;
    while (s.ship.foundered) {
      step(s);
      assert.ok(++n <= DELAY_TICKS + 1, `since ${name}: still foundered after ${n} ticks`);
    }
    assert.equal(n, ticks, `since ${name}`);
  }
});
