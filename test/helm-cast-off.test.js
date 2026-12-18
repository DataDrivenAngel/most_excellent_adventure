import assert from "node:assert/strict";
import test from "node:test";
import { WIND } from "../src/aero.js";
import { cell, example } from "../src/hull.js";
import { createState, install, moor, mooringCheck, step, toggleHelm, unmoor } from "../src/sim.js";
import { docks } from "../src/terrain.js";

// The ship spawns moored. At the helm, thrust or lift beyond a small deadband
// casts off inside step, through the same unmoor path as the G key, so a replay
// or a server reaches the same result. Steering alone never casts off, and
// nobody away from the helm can cast off.

const FIVE_MINUTES = 60 * 60 * 5; // ticks at DT = 1/60 s

// The game's spawn: berthed at the home dock in the ambient breeze.
function berthed(piloting = true) {
  const s = createState();
  s.ship.wind.set(WIND.x, 0, WIND.z);
  assert.equal(moor(s), true);
  if (piloting) toggleHelm(s);
  return s;
}

const json = (s) => JSON.stringify(s);

test("thrust at the helm casts off on the first tick and the ship gets under way", () => {
  for (const thrust of [1, -1, 0.3]) {
    const s = berthed();
    const berth = s.ship.pos.clone();
    step(s, { thrust });
    assert.equal(s.ship.moored, null, `thrust ${thrust} stayed moored`);
    assert.equal(s.ship.trialRunning, true);
    for (let i = 0; i < 180; i++) step(s, { thrust });
    assert.ok(s.ship.pos.distanceTo(berth) > 1, `thrust ${thrust} did not move the ship`);
  }
});

test("lift at the helm casts off and the ship climbs or sinks", () => {
  for (const lift of [1, -1]) {
    const s = berthed();
    const y = s.ship.altitude;
    step(s, { lift });
    assert.equal(s.ship.moored, null, `lift ${lift} stayed moored`);
    for (let i = 0; i < 60; i++) step(s, { lift });
    assert.ok(lift > 0 ? s.ship.altitude > y + 1 : s.ship.altitude < y - 1);
  }
});

test("casting off by throttle matches pressing G and then throttling", () => {
  const byThrottle = berthed();
  const byKey = berthed();
  unmoor(byKey);
  for (let i = 0; i < 90; i++) {
    step(byThrottle, { thrust: 1, steer: 0.4 });
    step(byKey, { thrust: 1, steer: 0.4 });
  }
  assert.equal(json(byThrottle), json(byKey));
});

test("steering alone or a command inside the deadband stays moored", () => {
  for (const command of [
    { steer: 1 },
    { steer: -1 },
    { thrust: 0.05 },
    { thrust: -0.05 },
    { lift: 0.05 },
    { lift: -0.04, thrust: 0.03, steer: 1 },
    {},
  ]) {
    const s = berthed();
    const berth = s.ship.pos.clone();
    for (let i = 0; i < 300; i++) step(s, command);
    assert.notEqual(s.ship.moored, null, `${JSON.stringify(command)} cast off`);
    assert.ok(s.ship.pos.distanceTo(berth) < 1e-9);
  }
});

test("just outside the deadband casts off", () => {
  for (const command of [{ thrust: 0.06 }, { thrust: -0.06 }, { lift: 0.06 }, { lift: -0.06 }]) {
    const s = berthed();
    step(s, command);
    assert.equal(s.ship.moored, null, `${JSON.stringify(command)} stayed moored`);
  }
});

test("away from the helm nothing casts off, even through five minutes of wind", () => {
  const s = berthed(false);
  const berth = s.ship.pos.clone();
  for (let i = 0; i < FIVE_MINUTES; i++) step(s, { thrust: 1, lift: 1, x: 1, z: 1 });
  assert.notEqual(s.ship.moored, null);
  assert.ok(s.ship.pos.distanceTo(berth) < 1e-6);
  assert.equal(s.ship.trialRunning, false);
});

test("non-finite helm values do not cast off and never produce NaN", () => {
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "1", null]) {
    const s = berthed();
    for (let i = 0; i < 120; i++) step(s, { thrust: bad, lift: bad, steer: bad });
    assert.notEqual(s.ship.moored, null, `${String(bad)} cast off`);
    assert.ok(Number.isFinite(s.ship.pos.x + s.ship.pos.y + s.ship.pos.z));
  }
});

test("a huge finite command casts off as full thrust, not faster", () => {
  const huge = berthed();
  const full = berthed();
  for (let i = 0; i < 120; i++) {
    step(huge, { thrust: 1e300, lift: -1e300 });
    step(full, { thrust: 1, lift: -1 });
  }
  assert.equal(huge.ship.moored, null);
  assert.equal(json(huge), json(full));
  assert.ok(Number.isFinite(huge.ship.vel.length()));
});

test("helm cast-off is deterministic", () => {
  const run = () => {
    const s = berthed();
    for (let i = 0; i < 600; i++)
      step(s, {
        thrust: i < 30 ? 0 : 0.8,
        steer: i % 120 < 60 ? 0.5 : -0.5,
        lift: i > 300 ? 0.5 : 0,
      });
    return json(s);
  };
  assert.equal(run(), run());
});

test("a cast-off tick with debris in flight and a part breaking is deterministic", () => {
  // A built hull at the helm, berthed, with one body already shed and a second
  // part breaking on the same tick the pilot throttles up.
  const prepare = () => {
    const s = createState();
    s.ship.wind.set(WIND.x, 0, WIND.z);
    install(s, example(false), true);
    assert.equal(moor(s), true);
    toggleHelm(s);
    s.ship.parts[cell(0, 1)].health = 0;
    step(s, {});
    s.ship.parts[cell(0, -1)].health = 0;
    return s;
  };
  const byThrottle = prepare();
  const byKey = prepare();
  assert.equal(byThrottle.ship.debris.length, 1);
  step(byThrottle, { thrust: 1 });
  unmoor(byKey);
  step(byKey, { thrust: 1 });
  assert.equal(byThrottle.ship.moored, null);
  assert.equal(byThrottle.piloting, true);
  assert.deepEqual(
    byThrottle.ship.debris.map((b) => b.id),
    [0, 1],
  );
  // Same tick as pressing G first: the trial clock and flight already ran.
  assert.equal(byThrottle.ship.trialTime, byKey.ship.trialTime);
  assert.ok(byThrottle.ship.trialTime > 0);
  assert.equal(json(byThrottle), json(byKey));
  const again = prepare();
  step(again, { thrust: 1 });
  assert.equal(json(again), json(byThrottle));
});

// A moor made while thrust or lift is still held must stick: the helm casts off
// on a new command, never on one held over from the approach.

// Under way at the helm, slow and inside the home berth, with a trial running.
function arriving() {
  const s = createState();
  s.ship.wind.set(WIND.x, 0, WIND.z);
  toggleHelm(s);
  unmoor(s); // starts the trial clock, as leaving a dock does
  for (let i = 0; i < 120; i++) step(s, {});
  s.ship.pos.set(docks[0].x, docks[0].y, docks[0].z);
  s.ship.vel.set(0.4, 0, 0);
  return s;
}

const HELD = [
  { thrust: 0.0500001 },
  { thrust: 1 },
  { thrust: -1 },
  { lift: 0.0500001 },
  { lift: 1 },
  { lift: -1 },
  { thrust: 1, lift: 1 },
  { thrust: 0.06, lift: -0.06 },
];

test("a moor made with thrust or lift held stays moored and keeps the trial", () => {
  for (const command of HELD) {
    const held = arriving();
    const released = arriving();
    assert.equal(moor(held), true);
    assert.equal(moor(released), true);
    for (let i = 0; i < 30; i++) {
      step(held, command);
      step(released, {});
    }
    const label = JSON.stringify(command);
    assert.notEqual(held.ship.moored, null, `${label} undid the moor`);
    assert.equal(held.ship.trialRunning, false, label);
    assert.equal(held.ship.trialTime, released.ship.trialTime, label);
    assert.ok(held.ship.trialTime > 1.9, label);
    assert.equal(held.ship.dockingSpeed, released.ship.dockingSpeed, label);
  }
});

test("holding through 300 ticks stays moored; release one tick, then throttle casts off", () => {
  for (const command of [{ thrust: 1 }, { lift: 1 }, { thrust: 1, lift: 1 }]) {
    const s = arriving();
    assert.equal(moor(s), true);
    for (let i = 0; i < 300; i++) step(s, command);
    assert.notEqual(s.ship.moored, null, `${JSON.stringify(command)} cast off while held`);
    step(s, {});
    assert.notEqual(s.ship.moored, null);
    step(s, command);
    assert.equal(s.ship.moored, null, `${JSON.stringify(command)} did not cast off`);
    assert.equal(s.ship.trialRunning, true);
  }
});

test("rising to a dock from below and pressing G with lift held keeps the berth", () => {
  // The reviewer's flow: below the dock the guide says too low, the pilot rises,
  // the check turns ok, and G is pressed with lift still down.
  const s = arriving();
  s.ship.pos.y = docks[0].y - 6;
  s.ship.altitude = docks[0].y - 6;
  s.ship.vel.setScalar(0);
  assert.equal(mooringCheck(s).reason, "height");
  let ticks = 0;
  while (!mooringCheck(s).ok) {
    step(s, { lift: 0.3 });
    assert.ok(++ticks < 600, "the check never turned ok");
  }
  assert.equal(moor(s), true);
  const time = s.ship.trialTime;
  for (let i = 0; i < 120; i++) step(s, { lift: 0.3 });
  assert.notEqual(s.ship.moored, null);
  assert.equal(s.ship.trialTime, time);
  assert.ok(time > 1);
});

test("the spawn berth casts off on the first thrust after a neutral helm tick", () => {
  const s = createState();
  s.ship.wind.set(WIND.x, 0, WIND.z);
  assert.equal(moor(s), true);
  for (let i = 0; i < 30; i++) step(s, {}); // standing on deck
  toggleHelm(s);
  step(s, {});
  assert.notEqual(s.ship.moored, null);
  step(s, { thrust: 1 });
  assert.equal(s.ship.moored, null);
});

test("taking the helm with W already held casts off on the first piloted tick", () => {
  const s = createState();
  assert.equal(moor(s), true);
  for (let i = 0; i < 30; i++) step(s, { thrust: 1, z: -1 }); // walking with W down
  assert.notEqual(s.ship.moored, null);
  toggleHelm(s);
  step(s, { thrust: 1 });
  assert.equal(s.ship.moored, null);
});

test("G casts off with input held, and the next ticks fly", () => {
  const s = arriving();
  assert.equal(moor(s), true);
  for (let i = 0; i < 10; i++) step(s, { thrust: 1 });
  unmoor(s);
  const berth = s.ship.pos.clone();
  for (let i = 0; i < 120; i++) step(s, { thrust: 1 });
  assert.equal(s.ship.moored, null);
  assert.ok(s.ship.pos.distanceTo(berth) > 1);
});

// Writes a JSON snapshot back into a live state of the same shape: vectors take
// their numbers, everything else is copied, so the state really went through
// JSON and the sim can step it.
function restoreInto(live, plain) {
  for (const [key, value] of Object.entries(plain)) {
    const target = live[key];
    if (target?.isVector3) target.set(value.x, value.y, value.z);
    else if (
      target &&
      typeof target === "object" &&
      value &&
      typeof value === "object" &&
      !Array.isArray(value)
    )
      restoreInto(target, value);
    else live[key] = value;
  }
  for (const key of Object.keys(live)) if (!(key in plain)) delete live[key];
  return live;
}

test("a state restored from JSON continues exactly as the original, armed or not", () => {
  const start = (armed) => {
    const s = arriving();
    moor(s);
    step(s, armed ? {} : { thrust: 1 });
    assert.equal(s.ship.castOffArmed, armed);
    return s;
  };
  for (const armed of [true, false]) {
    const original = start(armed);
    const copy = restoreInto(start(!armed), JSON.parse(json(original)));
    assert.equal(json(copy), json(original), `armed ${armed}: restore`);
    for (const command of [{ thrust: 1 }, {}, { thrust: 1 }]) {
      step(original, command);
      step(copy, command);
      assert.equal(json(copy), json(original), `armed ${armed}: after ${JSON.stringify(command)}`);
    }
  }
  assert.equal(createState().ship.castOffArmed, false);
});

test("a state with no or a non-boolean arming reads as not armed until a neutral tick", () => {
  for (const value of [undefined, 1, "true", null, Number.NaN]) {
    const s = arriving();
    moor(s);
    if (value === undefined) delete s.ship.castOffArmed;
    else s.ship.castOffArmed = value;
    step(s, { thrust: 1 });
    assert.notEqual(s.ship.moored, null, `${String(value)} read as armed`);
    assert.equal(s.ship.castOffArmed, false);
    step(s, {});
    assert.equal(s.ship.castOffArmed, true);
    step(s, { thrust: 1 });
    assert.equal(s.ship.moored, null);
  }
});

test("a throttle on the tick the helm tile is gone leaves nobody casting off", () => {
  // The helm tile can be gone before the helm-loss fallback drops the pilot
  // (shot away, or a restored state); nobody is left to command the ship.
  for (const command of [{ thrust: 1 }, { lift: 1 }, { thrust: -1, lift: -1 }]) {
    const s = createState();
    install(s, example(false), true);
    s.ship.wind.set(WIND.x, 0, WIND.z);
    assert.equal(moor(s), true);
    toggleHelm(s);
    step(s, {});
    const helm = Object.keys(s.ship.parts).find((id) => s.ship.parts[id].type === "helm");
    delete s.ship.parts[helm];
    const berth = s.ship.pos.clone();
    step(s, command);
    assert.notEqual(s.ship.moored, null, `${JSON.stringify(command)} cast off`);
    assert.equal(s.ship.trialRunning, false);
    for (let i = 0; i < 120; i++) step(s, command);
    assert.ok(s.ship.pos.distanceTo(berth) < 1e-9, "the helmless ship left its berth");
  }
});

test("a helm with no positive health casts nobody off", () => {
  // Health 0 stays in parts until detachBroken runs later in the tick, so the
  // cast-off must read the helm as gone the same way, or the ship leaves with
  // nobody aboard.
  for (const health of [0, -1, Number.NaN, "5", undefined]) {
    for (const command of [{ thrust: 1 }, { lift: 1 }]) {
      const label = `health ${String(health)} ${JSON.stringify(command)}`;
      const s = createState();
      install(s, example(false), true);
      s.ship.wind.set(WIND.x, 0, WIND.z);
      assert.equal(moor(s), true);
      toggleHelm(s);
      step(s, {});
      assert.equal(s.ship.castOffArmed, true);
      const helm = Object.values(s.ship.parts).find((p) => p.type === "helm");
      if (health === undefined) delete helm.health;
      else helm.health = health;
      const berth = s.ship.pos.clone();
      step(s, command);
      assert.notEqual(s.ship.moored, null, `${label} cast off`);
      assert.equal(s.ship.trialRunning, false, label);
      for (let i = 0; i < 120; i++) step(s, command);
      assert.ok(s.ship.pos.toArray().every(Number.isFinite), `${label} position not finite`);
      assert.ok(s.ship.pos.distanceTo(berth) < 1e-9, `${label} left its berth`);
    }
  }
});

test("a refused helm toggle while piloting leaves the arming as it was", () => {
  const s = arriving();
  moor(s);
  step(s, { thrust: 1 });
  assert.equal(s.ship.castOffArmed, false);
  // Not grounded: toggleHelm refuses and the pilot stays at the helm.
  s.player.grounded = false;
  toggleHelm(s);
  assert.equal(s.piloting, true);
  assert.equal(s.ship.castOffArmed, false);
  s.player.grounded = true;
  step(s, { thrust: 1 });
  assert.notEqual(s.ship.moored, null, "the held key cast off after a refused toggle");
});

test("moor with a key held, let go, throttle away: no dock damage, then one strike back", () => {
  const total = (s) => Object.values(s.ship.parts).reduce((sum, p) => sum + p.health, 0);
  const berth = { dock: 0, clear: 0, struck: 0, berthed: true };
  const s = arriving();
  assert.equal(moor(s), true);
  assert.equal(s.ship.castOffArmed, false);
  assert.deepEqual(s.ship.dockContact, berth);
  // Held from the approach: stays moored, not armed, inside the berth episode.
  for (let i = 0; i < 30; i++) {
    step(s, { thrust: 1 });
    assert.notEqual(s.ship.moored, null, `held tick ${i}`);
    assert.equal(s.ship.castOffArmed, false);
    assert.deepEqual(s.ship.dockContact, berth);
  }
  // Let go: armed, still moored, same episode.
  step(s, {});
  assert.equal(s.ship.castOffArmed, true);
  assert.deepEqual(s.ship.dockContact, berth);
  // Throttle: casts off and leaves the berth episode alone.
  step(s, { thrust: 1 });
  assert.equal(s.ship.moored, null);
  assert.deepEqual(s.ship.dockContact, berth);
  // Out of the berth and away: the episode never strikes and ends by itself.
  let ticks = 0;
  while (s.ship.dockContact && ticks < 600) {
    step(s, { thrust: 1 });
    ticks++;
    assert.equal(s.ship.dockContact?.berthed ?? true, true);
    assert.equal(s.ship.dockContact?.struck ?? 0, 0);
    assert.equal(s.ship.impact, null, `out tick ${ticks}`);
    assert.equal(total(s), 400, `out tick ${ticks}`);
  }
  assert.equal(s.ship.dockContact, null, "the berth episode never ended");
  // Back through the dock point fast in reverse, no moor: one strike.
  const episodes = new Set();
  let peak = 0;
  for (let i = 0; i < 600; i++) {
    step(s, { thrust: -1 });
    const episode = s.ship.dockContact;
    if (episode) {
      assert.equal(episode.berthed, false);
      assert.equal(episode.dock, 0);
      episodes.add(episode);
      peak = Math.max(peak, episode.struck);
    }
    if (s.ship.impact) assert.equal(s.ship.impact.dock, 0);
  }
  assert.equal(s.ship.moored, null);
  assert.equal(episodes.size, 1, "one contact episode");
  assert.ok(peak > 3, `peak ${peak} strikes`);
  assert.equal(total(s), 400 - Math.round((peak - 3) * 12));
});
