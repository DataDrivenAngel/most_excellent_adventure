import assert from "node:assert/strict";
import test from "node:test";
import { WIND } from "../src/aero.js";
import { collide } from "../src/contact.js";
import { stats } from "../src/parts.js";
import { createState, DT, install, moor, mooringCheck, step, toggleHelm } from "../src/sim.js";
import { docks } from "../src/terrain.js";
import { Vector3 } from "../vendor/three.core.min.js";

// Roadmap Phase 4 pass test, headless: the starter with both engines removed in
// the shipyard sails from the home dock downwind to the far dock, moors, casts
// off, beats back upwind with tacks and moors at home. Everything goes through
// createState, install, moor, toggleHelm and step, the way game.js does it; the
// pilot casts off as a player at the helm does, with a thrust command. The
// pilot below is a pure function of the ship's state, so the voyage is
// repeatable.
//
// The bounds below are loose on purpose: a sail-force change may move these
// numbers. Determinism is exact. The tables are measurements of the December
// 2026 sail force: apparent wind at the hull's centre, force at the centre
// with no moment, a constant 12 m² sail, 35% of the side force as leeway, no
// fin on the starter. Re-measure them when that force changes.
//
// Measured (6 m/s wind toward +x, full sail, 60 Hz, helm cast-off):
//   leg          ticks   trialTime   dockingSpeed   tacks
//   out, run      3670    61.183 s     0.451 m/s        0
//   home, beat   11261   187.700 s     0.472 m/s        6
// (ticks after the cast-off tick; the trial clock also counts that tick).
// The whole voyage is under 15 000 ticks, so it runs in the normal suite.
//
// Best steady velocity made good (VMG) straight upwind, by heading off the true
// wind (the best trim in 0.1 rad steps, 60 s at a fixed heading, open air).
// Measured on the tack the pilot calls tack -1 (heading upwind minus the
// angle); on the other tack the trim's sign flips, as trim = -tack * BEAT_TRIM:
//   off wind   30°    40°    45°    50°    60°    70°    80°    90°
//   trim      -0.1    0.0    0.1    0.2    0.3    0.5    0.9    1.0
//   speed     0.31   0.39   0.42   0.45   0.52   0.56   0.47   0.53 m/s
//   VMG       0.11   0.14   0.14   0.14   0.12   0.08   0.03  -0.03 m/s
// The ship slides about 20° to leeward of its heading, so a 47° heading makes a
// course about 70° off the wind.

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Heading off the wind while beating (rad): the measured best VMG band is 45-50°.
const CLOSE_HAULED = (47 * Math.PI) / 180;
// Beat when the target lies within this angle of dead upwind (rad); a reach
// straight at it makes no headway closer than that.
const BEAT_ZONE = CLOSE_HAULED + 0.35;
// Sail trim while beating (rad), toward the wind side of the hull.
const BEAT_TRIM = 0.2;
// Widest lane (m) each side of the wind line through the target before tacking,
// and the fraction of the remaining distance the lane narrows to near the dock,
// so the ship does not stray toward the islands beside the berths.
const LANE = 4;
const LANE_TAPER = 0.5;
const LANE_MIN = 1.5;
// Off the wind, how far (rad) the pilot aims to windward of the target to
// cancel the drift it measures from its own track.
const DRIFT_CORRECTION = 0.6;
// Helm gains: heading error to steer, and damping from the turn rate.
const STEER_GAIN = 2;
const TURN_DAMP = 0.6;
// The game's [ and ] keys trim in 0.1 rad steps up to 1 rad either side.
const TRIM_STEP = 0.1;
const TRIM_MAX = 1;
// The pilot asks to moor once this far inside a berth's radius (m).
const BERTH_MARGIN = 1;
// A leg that takes longer than this many ticks has failed.
const LEG_TICKS = 20000;

// The pilot: helm command and sail controls from the ship's state alone. Off
// the wind it squares the sail to the apparent wind and steers its track at the
// dock. Close to the wind it beats at CLOSE_HAULED, staying on its current tack
// (read from the heading) until it leaves the lane, then tacks.
function pilot(ship, dock) {
  const dx = dock.x - ship.pos.x;
  const dz = dock.z - ship.pos.z;
  const bearing = Math.atan2(dz, dx);
  // The sim's heading in the atan2(z, x) frame: forward is (cos yaw, -sin yaw).
  const heading = -ship.yaw;
  const upwind = Math.atan2(-ship.wind.z, -ship.wind.x);
  const apparent = Math.atan2(ship.wind.z - ship.vel.z, ship.wind.x - ship.vel.x);
  let want = bearing;
  let trim = wrap(apparent - heading);
  if (Math.abs(wrap(bearing - upwind)) < BEAT_ZONE) {
    // Signed distance from the wind line through the dock, positive on the side
    // a heading of upwind + CLOSE_HAULED sails toward.
    const lane = dx * Math.sin(upwind) - dz * Math.cos(upwind);
    const half = clamp(LANE_TAPER * Math.hypot(dx, dz), LANE_MIN, LANE);
    let tack = wrap(heading - upwind) >= 0 ? 1 : -1;
    if (tack > 0 && lane > half) tack = -1;
    else if (tack < 0 && lane < -half) tack = 1;
    want = upwind + tack * CLOSE_HAULED;
    trim = -tack * BEAT_TRIM;
  } else if (Math.hypot(ship.vel.x, ship.vel.z) > 0.1) {
    const track = Math.atan2(ship.vel.z, ship.vel.x);
    want = bearing + clamp(wrap(bearing - track), -DRIFT_CORRECTION, DRIFT_CORRECTION);
  }
  const steer = clamp(STEER_GAIN * wrap(want - heading) + TURN_DAMP * ship.turn, -1, 1);
  return {
    command: { thrust: 0, steer, lift: 0 },
    sailTrim: clamp(Math.round(trim / TRIM_STEP) * TRIM_STEP, -TRIM_MAX, TRIM_MAX),
    reef: 1,
  };
}

// Cast off from the helm as a player does: a neutral tick, then a thrust tap.
// The engines are gone, so the thrust moves nothing; it only leaves the berth.
function castOffAtHelm(state) {
  step(state, {});
  step(state, { thrust: 1 });
  assert.equal(state.ship.moored, null);
}

// Spawn as game.js does (steady wind, berthed at the home dock), strip both
// engine bays through the shipyard's path (a clone of the parts with each bay
// set to "empty", then install without replacing), take the helm and cast off.
function castOff() {
  const state = createState();
  state.ship.wind.set(WIND.x, 0, WIND.z);
  assert.equal(moor(state), true);
  const draft = structuredClone(state.ship.parts);
  draft.port = { type: "empty", health: 100 };
  draft.starboard = { type: "empty", health: 100 };
  install(state, draft, false);
  toggleHelm(state);
  assert.equal(state.piloting, true);
  castOffAtHelm(state);
  return state;
}

// True when the hull overlaps island rock, tested on a copy so the probe
// cannot push the real ship.
const touchesRock = (ship) =>
  collide({ ...ship, pos: ship.pos.clone(), vel: ship.vel.clone() }) !== null;

// Fly one leg to `dock` and moor there, giving up after `limit` ticks. Counts
// ticks, tacks (heading crossing dead upwind), each reason mooringCheck gave
// for a refused mooring attempt and, with `probe`, ticks touching rock.
function sailLeg(state, dock, { probe = false, limit = LEG_TICKS } = {}) {
  const { ship } = state;
  const upwind = () => wrap(-ship.yaw - Math.atan2(-ship.wind.z, -ship.wind.x));
  const start = { x: ship.pos.x, z: ship.pos.z };
  let tacks = 0;
  let rock = 0;
  let ticks = 0;
  const refused = {};
  for (; ticks < limit; ticks++) {
    const near = Math.hypot(dock.x - ship.pos.x, dock.z - ship.pos.z) < dock.r - BERTH_MARGIN;
    if (near) {
      const { reason } = mooringCheck(state);
      if (moor(state)) break;
      refused[reason] = (refused[reason] ?? 0) + 1;
    }
    const { command, sailTrim, reef } = pilot(ship, dock);
    ship.sailTrim = sailTrim;
    ship.reef = reef;
    const before = upwind();
    step(state, command);
    const after = upwind();
    if (Math.abs(before) < Math.PI / 2 && Math.sign(before) !== Math.sign(after)) tacks++;
    if (probe && touchesRock(ship)) rock++;
  }
  return {
    ticks,
    tacks,
    rock,
    refused,
    moored: ship.moored !== null,
    trialTime: ship.trialTime,
    dockingSpeed: ship.dockingSpeed,
    // Upwind progress per second against the true wind (toward -x here).
    madeGood: (start.x - ship.pos.x) / (ticks * DT),
  };
}

// The round trip, with island probing. Deterministic, so one run serves every
// test that reads it.
let trip;
function voyage() {
  if (trip) return trip;
  const state = castOff();
  const out = sailLeg(state, docks[1], { probe: true });
  castOffAtHelm(state);
  const home = sailLeg(state, docks[0], { probe: true });
  trip = { state, out, home };
  return trip;
}

test("an engine-less starter has no propulsion", () => {
  const state = castOff();
  assert.equal(stats(state.ship.parts).acceleration, 0);
  assert.equal(state.ship.parts.port.type, "empty");
  assert.equal(state.ship.parts.starboard.type, "empty");
  assert.equal(state.ship.moored, null);
  assert.equal(state.ship.trialRunning, true);
});

// The trial record of a leg, printed in the test log.
const record = (leg) =>
  `${leg.ticks} ticks, trialTime ${leg.trialTime.toFixed(3)} s, dockingSpeed ` +
  `${leg.dockingSpeed.toFixed(3)} m/s, ${leg.tacks} tacks, made good ${leg.madeGood.toFixed(3)} m/s upwind, ` +
  `refused moorings ${JSON.stringify(leg.refused)}`;

test("it runs downwind to the far dock and moors below mooring speed", (t) => {
  const { out } = voyage();
  t.diagnostic(`out: ${record(out)}`);
  assert.equal(out.moored, true, JSON.stringify(out.refused));
  assert.deepEqual(out.refused, {});
  assert.equal(out.tacks, 0);
  assert.ok(out.ticks < 5000, `out leg took ${out.ticks} ticks`);
  // The trial clock ran from the cast-off tick through every tick of the leg
  // and stopped at mooring.
  assert.ok(Math.abs(out.trialTime - (out.ticks + 1) * DT) < 1e-9);
  assert.ok(out.dockingSpeed > 0 && out.dockingSpeed < 2);
});

test("it beats back upwind with tacks and moors at the home dock", (t) => {
  const { home, state } = voyage();
  t.diagnostic(`home: ${record(home)}`);
  assert.equal(home.moored, true, JSON.stringify(home.refused));
  assert.deepEqual(home.refused, {});
  assert.ok(home.tacks >= 2, `home leg made ${home.tacks} tacks`);
  assert.ok(home.madeGood > 0.1, `made good ${home.madeGood} m/s upwind`);
  assert.ok(Math.abs(home.trialTime - (home.ticks + 1) * DT) < 1e-9);
  assert.ok(home.dockingSpeed > 0 && home.dockingSpeed < 2);
  const berth = docks[0];
  assert.ok(Math.hypot(state.ship.pos.x - berth.x, state.ship.pos.z - berth.z) < berth.r);
});

test("the voyage touches no rock and damages nothing", () => {
  const { out, home, state } = voyage();
  assert.equal(out.rock + home.rock, 0);
  for (const part of Object.values(state.ship.parts)) assert.equal(part.health, 100);
  assert.deepEqual(state.ship.debris, []);
});

// The aggregate's Vector3 fields, rebuilt after a JSON round trip. A test
// helper only; the snapshot codec is netcode work.
const VECTORS = { ship: ["pos", "vel", "wind"], player: ["pos", "vel", "run"] };
function revive(json) {
  const state = JSON.parse(json);
  for (const [owner, keys] of Object.entries(VECTORS))
    for (const key of keys) state[owner][key] = new Vector3().copy(state[owner][key]);
  return state;
}

test("two voyages end in identical state, and a mid-beat JSON round trip continues identically", () => {
  const first = JSON.stringify(voyage().state);
  const again = castOff();
  sailLeg(again, docks[1]);
  castOffAtHelm(again);
  sailLeg(again, docks[0]);
  assert.equal(JSON.stringify(again), first);

  const state = castOff();
  sailLeg(state, docks[1]);
  castOffAtHelm(state);
  // Stop partway up the beat, after the first tacks.
  assert.equal(sailLeg(state, docks[0], { limit: 4000 }).moored, false);
  const resumed = revive(JSON.stringify(state));
  sailLeg(state, docks[0]);
  sailLeg(resumed, docks[0]);
  assert.equal(JSON.stringify(resumed), JSON.stringify(state));
  assert.equal(JSON.stringify(state), first);
});
