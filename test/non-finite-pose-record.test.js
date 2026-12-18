import assert from "node:assert/strict";
import test from "node:test";
import { lookout } from "../src/hull.js";
import {
  attach,
  climbLadder,
  createState,
  deckLocal,
  grabLedge,
  install,
  moor,
  step,
  toggleHelm,
  unmoor,
} from "../src/sim.js";

// A RECORD of what `step` does today when the ship's pose turns non-finite with
// a player aboard, not a rule it should keep. Nothing in the sim refuses such a
// pose (docs/netcode-handoff.md); when something does, edit this table.
//
// Each row sets one ship field to +Infinity, -Infinity and NaN in turn, then
// steps 120 ticks. An outcome is "finite" (the player's position and velocity
// stay finite for all 120 ticks), "throws N" (step throws on tick N) or
// "non-finite from N" (the player's position or velocity is non-finite after
// tick N and step keeps going to tick 120). One outcome stands for all three
// values; an array gives them in the order +Infinity, -Infinity, NaN.
//
// The ship is moored, cast off, or foundered (cast off, then its root part
// lost). A wreck takes no pilot, so no row puts one at its helm.

const TICKS = 120;
const VALUES = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN];
const FIELDS = [
  ["pos", "x"],
  ["pos", "y"],
  ["pos", "z"],
  ["vel", "x"],
  ["vel", "y"],
  ["vel", "z"],
  ["yaw"],
  ["bank"],
  ["turn"],
];

function stand(s, x, y, z) {
  const { ship, player } = s;
  const local = player.pos.clone().set(x, y, z);
  const bow = local.clone().set(0, 0, 1);
  const up = local.clone().set(0, 1, 0);
  player.pos.copy(local.applyAxisAngle(bow, ship.bank).applyAxisAngle(up, ship.yaw).add(ship.pos));
}

function settle(s, ticks, input = {}) {
  for (let i = 0; i < ticks; i++) step(s, input);
}

function roped(s) {
  attach(s, 0);
  settle(s, 60); // past the first short pull, so the line holds its length
  return Boolean(s.player.rope) && s.player.rope.pull <= 0;
}

const STATES = {
  "at the helm": {
    enter: (s) => {
      toggleHelm(s);
      return s.piloting;
    },
  },
  "walking the deck": {
    enter: (s) => s.player.grounded && !s.player.onIsland,
  },
  "airborne over the deck": {
    enter: (s) => {
      step(s, { jump: true });
      return !s.player.grounded && !s.player.rope;
    },
  },
  "pulled in by a new rope": {
    enter: (s) => {
      attach(s, 0);
      return Boolean(s.player.rope) && s.player.rope.pull > 0;
    },
  },
  "on a locked rope": { enter: roped },
  "reeling out a rope": { enter: roped, input: { reel: 1 } },
  "climbing a ladder": {
    enter: (s) => {
      stand(s, 2, 0, 1); // the foot of the lookout ladder
      climbLadder(s);
      settle(s, 5);
      return Boolean(s.player.climb) && !s.player.climb.ledge;
    },
  },
  "pulling up a ledge": {
    enter: (s) => {
      s.player.grounded = false;
      stand(s, 0, -0.6, 2); // just off the starboard edge of the starter deck
      grabLedge(s);
      settle(s, 5);
      return Boolean(s.player.climb?.ledge);
    },
  },
};

function aboard(name, ship, hull) {
  const { enter } = STATES[name];
  const s = createState();
  if (hull) install(s, hull(), true);
  assert.ok(moor(s), "the ship moors at the start");
  settle(s, 5);
  if (ship !== "moored") {
    unmoor(s);
    settle(s, 30);
  }
  if (ship === "foundered") {
    s.ship.parts.hull.health = 0;
    step(s, {});
    assert.ok(s.ship.foundered, "the ship founders");
  }
  assert.ok(enter(s), `the player is ${name}`);
  assert.equal(Boolean(s.ship.moored), ship === "moored");
  assert.equal(Boolean(s.ship.foundered), ship === "foundered");
  assert.ok(Number.isFinite(deckLocal(s.ship, s.player.pos).y), "the setup is finite");
  return s;
}

const finite = (v) => [v.x, v.y, v.z].every(Number.isFinite);

function outcome(name, ship, hull, field, value) {
  const s = aboard(name, ship, hull);
  if (field.length === 2) s.ship[field[0]][field[1]] = value;
  else s.ship[field[0]] = value;
  const input = STATES[name].input ?? {};
  let from = null;
  for (let tick = 1; tick <= TICKS; tick++) {
    try {
      step(s, input);
    } catch {
      return `throws ${tick}`;
    }
    if (from === null && !(finite(s.player.pos) && finite(s.player.vel))) from = tick;
  }
  return from === null ? "finite" : `non-finite from ${from}`;
}

const castOffAtHelm = {
  pos: [["non-finite from 1", "non-finite from 1", "throws 2"], "throws 3"],
  vel: [["non-finite from 1", "non-finite from 1", "throws 2"], "throws 2", "throws 2"],
};
const climbCastOff = (tick) => ({
  pos: [[`throws ${tick}`, `throws ${tick}`, "throws 2"], "throws 3"],
  vel: [[`throws ${tick}`, `throws ${tick}`, "throws 2"], "throws 2", "throws 2"],
});
// A wreck at -Infinity height is below the altitude floor, so the recovery
// puts it back at its dock on the first tick, player and all.
const wreckHeight = (other) => [other, "finite", other];
const onWreck = {
  pos: ["throws 1", wreckHeight("throws 1")],
  vel: "throws 1",
  yaw: "throws 1",
  turn: "throws 1",
};
const climbWreck = (tick) => {
  const { pos, vel } = climbCastOff(tick);
  return { pos: [pos[0], wreckHeight("throws 3")], vel, yaw: "throws 2", turn: "throws 2" };
};

// pos and vel list x, y, z; a two-item pos list means z repeats x.
const ROWS = [
  [
    "at the helm",
    "moored",
    null,
    { pos: "finite", vel: "finite", yaw: "throws 2", turn: "finite" },
  ],
  ["at the helm", "cast off", null, { ...castOffAtHelm, yaw: "throws 2", turn: "throws 2" }],
  [
    "walking the deck",
    "moored",
    null,
    { pos: "throws 1", vel: "finite", yaw: "throws 1", turn: "finite" },
  ],
  [
    "walking the deck",
    "cast off",
    null,
    { pos: "throws 1", vel: "throws 1", yaw: "throws 1", turn: "throws 1" },
  ],
  [
    "airborne over the deck",
    "moored",
    null,
    { pos: "throws 1", vel: "finite", yaw: "throws 1", turn: "finite" },
  ],
  [
    "airborne over the deck",
    "cast off",
    null,
    { pos: "throws 1", vel: "throws 1", yaw: "throws 1", turn: "throws 1" },
  ],
  [
    "pulled in by a new rope",
    "moored",
    null,
    { pos: "throws 1", vel: "finite", yaw: "throws 1", turn: "finite" },
  ],
  [
    "pulled in by a new rope",
    "cast off",
    null,
    { pos: "throws 1", vel: "throws 1", yaw: "throws 1", turn: "throws 1" },
  ],
  [
    "on a locked rope",
    "moored",
    null,
    { pos: "finite", vel: "finite", yaw: "throws 1", turn: "finite" },
  ],
  [
    "on a locked rope",
    "moored",
    lookout,
    { pos: "throws 1", vel: "finite", yaw: "throws 1", turn: "finite" },
  ],
  [
    "on a locked rope",
    "cast off",
    null,
    { pos: "throws 1", vel: "throws 1", yaw: "throws 1", turn: "throws 1" },
  ],
  [
    "reeling out a rope",
    "moored",
    null,
    { pos: "finite", vel: "finite", yaw: "throws 1", turn: "finite" },
  ],
  [
    "reeling out a rope",
    "cast off",
    null,
    { pos: "throws 1", vel: "throws 1", yaw: "throws 1", turn: "throws 1" },
  ],
  [
    "climbing a ladder",
    "moored",
    lookout,
    { pos: "finite", vel: "finite", yaw: "throws 2", turn: "finite" },
  ],
  [
    "climbing a ladder",
    "cast off",
    lookout,
    { ...climbCastOff(60), yaw: "throws 2", turn: "throws 2" },
  ],
  [
    "pulling up a ledge",
    "moored",
    null,
    { pos: "finite", vel: "finite", yaw: "throws 2", turn: "finite" },
  ],
  [
    "pulling up a ledge",
    "cast off",
    null,
    { ...climbCastOff(38), yaw: "throws 2", turn: "throws 2" },
  ],
  ["walking the deck", "foundered", null, onWreck],
  ["airborne over the deck", "foundered", null, onWreck],
  ["pulled in by a new rope", "foundered", null, onWreck],
  ["on a locked rope", "foundered", null, onWreck],
  ["reeling out a rope", "foundered", null, onWreck],
  ["climbing a ladder", "foundered", lookout, climbWreck(60)],
  ["pulling up a ledge", "foundered", null, climbWreck(38)],
];

function expected({ pos, vel, yaw, turn }) {
  const axes = (list) => {
    if (!Array.isArray(list)) return [list, list, list];
    return list.length === 2 ? [list[0], list[1], list[0]] : list;
  };
  // Bank behaves as yaw in every row.
  return [...axes(pos), ...axes(vel), yaw, yaw, turn];
}

for (const [name, ship, hull, record] of ROWS) {
  const where = `${ship}${hull ? `, ${hull.name} hull` : ""}`;
  test(`record: a player ${name}, ship ${where}, non-finite ship pose`, () => {
    const want = expected(record);
    const got = FIELDS.map((field, i) => {
      const outcomes = VALUES.map((value) => outcome(name, ship, hull, field, value));
      const same = outcomes.every((o) => o === outcomes[0]);
      const one = Array.isArray(want[i]) ? outcomes : same ? outcomes[0] : outcomes;
      return [field.join("."), one];
    });
    assert.deepEqual(
      Object.fromEntries(got),
      Object.fromEntries(FIELDS.map((field, i) => [field.join("."), want[i]])),
    );
  });
}
