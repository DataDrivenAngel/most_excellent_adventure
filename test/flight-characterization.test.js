import assert from "node:assert/strict";
import test from "node:test";
import { cell, example, piece } from "../src/hull.js";
import { createState, install, moor, step, toggleHelm, unmoor } from "../src/sim.js";

// Characterization of the analytic flight model. Together with the helm trace in
// trace.test.js it covers the paths that trace does not: wind-driven sail force,
// lift-pod capacity, cargo mass, custom-hull handling, damaged engines, and fins
// with airflow-scaled rudder authority. A refactor must
// keep these within 1e-9. A deliberate change of behavior must update the
// expected values in the same commit, with the reason, so review sees it.

function close(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} drifted from ${expected}`);
}

function assertShip(state, expected) {
  const { ship } = state;
  for (const [field, vector] of [
    ["position", ship.pos],
    ["velocity", ship.vel],
  ])
    vector.toArray().forEach((value, i) => {
      close(value, expected[field][i], `${field}[${i}]`);
    });
  for (const field of ["yaw", "turn", "bank", "rollRate", "drive", "altitude"])
    close(ship[field], expected[field], field);
  assert.equal(ship.impact, null);
  // Only a recovery clears a founder, and it sets recoveredAt: so these runs
  // never took the root to zero.
  assert.equal(ship.foundered, null);
  assert.equal(ship.recoveredAt, null);
}

// Each run casts off from the spawn berth at the home dock, as the game does.
// Mooring a ship at rest changes no flight state, and a ship leaving its berth
// does not strike that dock, so these runs stay about flight, not dock contact.
function fly(setup, input, ticks) {
  const state = createState();
  setup(state);
  assert.ok(moor(state));
  unmoor(state);
  toggleHelm(state);
  for (let t = 0; t < ticks; t++) step(state, input(t));
  return state;
}

test("the starter sails and turns in a steady wind", () => {
  const state = fly(
    (s) => s.ship.wind.set(6, 0, 2),
    (t) => (t < 60 ? { thrust: 0.5, steer: 0.2 } : { steer: -0.3, lift: 0.4 }),
    180,
  );
  assertShip(state, {
    position: [4.587990600368647, 2.4392660535990816, 0.6575856738308979],
    velocity: [0.9781667549993213, 1.3700778493119037, 0.20376063184173532],
    yaw: 0.3816623226567174,
    turn: 0.37369792845247135,
    bank: -0.02848047003953291,
    rollRate: 0.0071022569227764745,
    drive: 0.0015237959690349054,
    altitude: 3.200000000000005,
  });
});

test("an overloaded raft with cargo sinks while sailing in wind", () => {
  const state = fly(
    (s) => {
      const parts = example(true);
      parts[cell(1, 2)] = piece("lift", 1, 2);
      const crate = piece("crate", -1, 2);
      crate.contents = [{ item: "ore", qty: 4 }];
      parts[cell(-1, 2)] = crate;
      install(s, parts, true);
      s.ship.wind.set(6, 0, 2);
    },
    (t) => ({ thrust: t < 60 ? 0.5 : 0, steer: 0.3, lift: t < 90 ? 1 : -1 }),
    200,
  );
  // Re-recorded when the lift limit became a cap on every controller: from tick
  // 90 the pilot's full descent now sinks at the climb rate instead of only the
  // deficit rate, so only the vertical numbers moved.
  assertShip(state, {
    position: [3.0751368466197215, -3.762974577701325, 0.5507239342567514],
    velocity: [0.5633272796266564, -3.0700169626127964, 0.1230225188266832],
    yaw: -0.8048960036614453,
    turn: -0.2583766432511816,
    bank: 0.017637521203942463,
    rollRate: -0.0020875649667626965,
    drive: 0.0005858985032736782,
    altitude: -4.9367352892148,
  });
});

test("a skiff with spare lift climbs and descends through powered turns", () => {
  const state = fly(
    (s) => {
      const parts = example(false);
      parts[cell(1, 2)] = piece("liftLight", 1, 2);
      parts[cell(-1, -2)] = piece("lift", -1, -2);
      install(s, parts, true);
    },
    (t) => ({ thrust: 1, steer: t < 80 ? -0.7 : 0.5, lift: t % 60 < 30 ? 1 : -0.5 }),
    200,
  );
  // Updated when PR #19 (35b6c7c) made rudder authority scale with airflow: the
  // skiff starts from rest in still air, so its first turns answer the helm more
  // weakly. Recorded from dev 84ab514; the foundation reproduces it exactly.
  assertShip(state, {
    position: [13.710990186215875, 2.7872966273185615, -7.057864995246725],
    velocity: [7.010535037063153, 0.2262465771630147, -3.007551678215153],
    yaw: 0.05236045754762313,
    turn: -0.515664775046044,
    bank: 0.09532158392194127,
    rollRate: -0.0009159323039502914,
    drive: 0.999929375451912,
    altitude: 3.508771929824573,
  });
});

test("a damaged port engine pulls the starter off course, then reverses", () => {
  const state = fly(
    (s) => {
      s.ship.parts.port.health = 40;
      s.ship.parts.mast.health = 55;
    },
    (t) => ({ thrust: t < 120 ? 1 : -0.6 }),
    200,
  );
  assertShip(state, {
    position: [9.74779050019157, -0.08419623970064519, -1.239703547735398],
    velocity: [0.6831992975886203, -0.34428274458612707, 0.19378852810509817],
    yaw: 0.3685220829262003,
    turn: -0.10845894509432834,
    bank: 0.005440649064648209,
    rollRate: 0.016508816270319256,
    drive: -0.5651000912429641,
    altitude: 0,
  });
});

test("a finned raft in a quartering breeze turns with airflow-scaled rudder", () => {
  // Detects changes to fin damping and to rudder authority. With FIN_DAMP 0.4
  // the two fins shed 0.8 /s, just under the 0.85 /s FIN_MAX cap. Re-recorded
  // when FIN_DAMP moved from 1.1 to 0.4 so extra fins matter.
  const state = fly(
    (s) => {
      const parts = example(true);
      parts[cell(-4, 1)] = piece("fin", -4, 1, 0, 0);
      parts[cell(-4, -1)] = piece("fin", -4, -1, 0, 0);
      install(s, parts, true);
      s.ship.wind.set(-4.2, 0, 4.2);
    },
    (t) => ({ thrust: t < 90 ? 0.6 : 0, steer: t < 60 ? 0.8 : -0.4 }),
    240,
  );
  assertShip(state, {
    position: [5.984839000018681, -0.22281935910050282, 2.553161594827473],
    velocity: [0.7824949082610166, -0.08485243616734497, 0.12340289054629672],
    yaw: 0.23421365094636573,
    turn: 0.3426090866918614,
    bank: -0.025563769295504878,
    rollRate: 0.0042620363387272965,
    drive: 0.0004559758505253456,
    altitude: 0,
  });
});

test("the starter holds, flies by hand, ignores stick noise and re-captures", () => {
  // Hold 4 m, climb by hand, a command inside the deadband, descend by hand,
  // then let go. The hold re-captures at 6 m where the descent ended.
  const lift = (t) => (t < 60 ? 0 : t < 120 ? 1 : t < 150 ? 0.03 : t < 180 ? -1 : 0);
  const state = createState();
  state.ship.altitudeTarget = 4;
  toggleHelm(state);
  const marks = {};
  for (let t = 0; t < 300; t++) {
    step(state, { thrust: 0.6, steer: t < 120 ? 0.3 : -0.2, lift: lift(t) });
    if ([60, 120, 150, 180].includes(t + 1))
      marks[t + 1] = [state.ship.altitude, state.ship.altitudeTarget, state.ship.altitudeManual];
  }
  const eight = 7.999999999999986;
  const six = 5.999999999999993;
  assert.deepEqual(marks, {
    60: [4, 4, false],
    120: [eight, eight, true],
    150: [eight, eight, false],
    180: [six, six, true],
  });
  assert.equal(state.ship.altitudeTarget, six);
  assert.equal(state.ship.altitudeManual, false);
  assertShip(state, {
    position: [20.196948087834077, 5.5128100962625854, 7.683359988206107],
    velocity: [6.039705438020423, 0.3893024019456905, 1.611950738604604],
    yaw: -0.015729776269495448,
    turn: 0.24993913235304838,
    bank: -0.041311299606403756,
    rollRate: -0.00030053239371864265,
    drive: 0.5999996438895046,
    altitude: six,
  });
});
