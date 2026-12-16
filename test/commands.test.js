import assert from "node:assert/strict";
import test from "node:test";
import { readCommands, TRIM_LIMIT } from "../src/commands.js";
import { lookout } from "../src/hull.js";
import {
  attach,
  climbLadder,
  createState,
  grabLedge,
  install,
  moor,
  step,
  toggleHelm,
  unmoor,
} from "../src/sim.js";
import { restore, snapshot } from "../src/snapshot.js";
import { docks } from "../src/terrain.js";
import { Vector3 } from "../vendor/three.core.min.js";

const wire = (state) => JSON.stringify(snapshot(state));

// The same session twice: once calling the offline wrappers between ticks, once
// passing the equivalent commands to step(). Snapshots must match every tick.
// `actions[t]` lists [wrapperCall, command] pairs for the step from tick t.
function assertSameAsWrappers({ setup, actions, input, ticks }) {
  const a = setup();
  const b = setup();
  for (let t = 0; t < ticks; t++) {
    const pairs = actions[t] ?? [];
    for (const [call] of pairs) call(a);
    step(a, input(t));
    step(
      b,
      input(t),
      pairs.map(([, command]) => command),
    );
    assert.equal(wire(b), wire(a), `diverged at tick ${t + 1}`);
  }
}

const release = (s) => {
  s.player.rope = null;
};

test("helm commands match toggleHelm: pilot a turn, leave the helm and jump", () => {
  assertSameAsWrappers({
    setup: createState,
    actions: {
      0: [[toggleHelm, { type: "helm", active: true }]],
      90: [[toggleHelm, { type: "helm", active: false }]],
    },
    input: (t) => (t < 90 ? { thrust: 1, steer: 1, lift: 1 } : { jump: t === 120 }),
    ticks: 400,
  });
});

test("grapple and release commands match attach and rope release", () => {
  assertSameAsWrappers({
    setup: createState,
    actions: {
      30: [[attach, { type: "grapple", anchor: 0 }]],
      80: [[(s) => attach(s, 1), { type: "grapple", anchor: 1 }]],
      150: [[release, { type: "release" }]],
    },
    input: (t) => (t < 30 ? { z: 1 } : { x: t % 40 < 20 ? 1 : -1, reel: t < 120 ? -1 : 0 }),
    ticks: 260,
  });
});

test("fixed and part anchors decode to the same anchors attach receives", () => {
  assertSameAsWrappers({
    setup: () => {
      const s = createState();
      s.player.grounded = false;
      s.player.pos.set(0, 0, -10);
      return s;
    },
    actions: {
      0: [
        [
          (s) => attach(s, { fixed: new Vector3(0, 10, -10) }),
          { type: "grapple", anchor: { fixed: [0, 10, -10] } },
        ],
      ],
      40: [
        [
          (s) => attach(s, { local: new Vector3(1, 3, 0), part: "mast" }),
          { type: "grapple", anchor: { local: [1, 3, 0], part: "mast" } },
        ],
      ],
    },
    input: (t) => ({ x: t < 30 ? 1 : -1 }),
    ticks: 120,
  });
});

test("climb commands match climbLadder on a moving ship", () => {
  assertSameAsWrappers({
    setup: () => {
      const s = createState();
      install(s, lookout(), true);
      s.player.pos.set(2, 0, 1);
      s.ship.vel.x = 3;
      s.ship.turn = 0.4;
      return s;
    },
    actions: { 0: [[climbLadder, { type: "climb" }]], 67: [[climbLadder, { type: "climb" }]] },
    input: () => ({}),
    ticks: 150,
  });
});

test("a climb command pulls up a ledge when no ladder is near, like game.js", () => {
  const offEdge = () => {
    const s = createState();
    s.player.grounded = false;
    s.player.pos.set(0, -0.6, 2);
    return s;
  };
  assertSameAsWrappers({
    setup: offEdge,
    actions: {
      0: [
        [
          (s) => {
            climbLadder(s);
            if (!s.player.climb) grabLedge(s);
          },
          { type: "climb" },
        ],
      ],
    },
    input: () => ({}),
    ticks: 90,
  });
  const s = offEdge();
  step(s, {}, [{ type: "climb" }]);
  assert.equal(s.player.climb?.ledge, true);
});

test("commands in one tick apply in list order", () => {
  // At a ladder on deck: climbing first leaves the deck, so the helm refuses;
  // taking the helm first means no ladder is in reach.
  const atLadder = () => {
    const s = createState();
    install(s, lookout(), true);
    s.player.pos.set(2, 0, 1);
    return s;
  };
  const climbFirst = atLadder();
  step(climbFirst, {}, [{ type: "climb" }, { type: "helm", active: true }]);
  assert.ok(climbFirst.player.climb && !climbFirst.piloting);
  const helmFirst = atLadder();
  step(helmFirst, {}, [{ type: "helm", active: true }, { type: "climb" }]);
  assert.ok(helmFirst.piloting && !helmFirst.player.climb);
});

test("helm commands are idempotent across repeated ticks", () => {
  const s = createState();
  for (let i = 0; i < 5; i++) step(s, {}, [{ type: "helm", active: true }]);
  assert.equal(s.piloting, true);
  step(s, {}, [{ type: "helm", active: false }]);
  step(s, {}, [{ type: "helm", active: false }]);
  assert.equal(s.piloting, false);
});

test("distinct line actions run in declared order", () => {
  const swap = createState();
  step(swap, {}, [{ type: "grapple", anchor: 0 }]);
  step(swap, {}, [{ type: "release" }, { type: "grapple", anchor: 1 }]);
  assert.equal(swap.player.rope?.index, 1);
  const drop = createState();
  step(drop, {}, [{ type: "grapple", anchor: 0 }]);
  step(drop, {}, [{ type: "grapple", anchor: 1 }, { type: "release" }]);
  assert.equal(drop.player.rope, null);
});

test("a grapple alone switches a held line", () => {
  const s = createState();
  step(s, {}, [{ type: "grapple", anchor: 0 }]);
  step(s, {}, [{ type: "grapple", anchor: 1 }]);
  assert.equal(s.player.rope?.index, 1);
});

test("moor commands match moor and unmoor at a dock and are idempotent", () => {
  const atDock = () => {
    const s = createState();
    s.ship.pos.set(docks[0].x, docks[0].y, docks[0].z);
    s.ship.wind.set(6, 0, 0);
    return s;
  };
  assertSameAsWrappers({
    setup: atDock,
    actions: {
      0: [[moor, { type: "moor", active: true }]],
      1: [[() => {}, { type: "moor", active: true }]],
      120: [[unmoor, { type: "moor", active: false }]],
      121: [[() => {}, { type: "moor", active: false }]],
    },
    input: () => ({}),
    ticks: 200,
  });
  const far = createState();
  far.ship.pos.set(80, 0, 80);
  step(far, {}, [{ type: "moor", active: true }]);
  assert.equal(far.ship.moored, null); // too far from any dock
});

test("a repeated action type rejects the whole envelope before any action runs", () => {
  for (const envelope of [
    [
      { type: "helm", active: true },
      { type: "helm", active: true },
    ],
    [
      { type: "grapple", anchor: 9 },
      { type: "grapple", anchor: 1 },
    ],
    [
      { type: "grapple", anchor: 0 },
      { type: "grapple", anchor: 1 },
    ],
    [{ type: "climb" }, { type: "helm", active: true }, { type: "climb" }],
    [{ type: "helm" }, { type: "moor", active: true }, { type: "helm", active: true }],
  ]) {
    const reference = createState();
    install(reference, lookout(), true);
    reference.player.pos.set(2, 0, 1);
    step(reference);
    const s = createState();
    install(s, lookout(), true);
    s.player.pos.set(2, 0, 1);
    step(s, {}, envelope);
    assert.equal(wire(s), wire(reference), JSON.stringify(envelope));
  }
  // Unknown types are ignored, not counted, so they never reject an envelope.
  const s = createState();
  step(s, {}, [{ type: "teleport" }, { type: "teleport" }, { type: "helm", active: true }]);
  assert.equal(s.piloting, true);
});

test("trim and reef commands set the sail, clamped and idempotent", () => {
  const s = createState();
  step(s, {}, [
    { type: "trim", value: 0.4 },
    { type: "reef", value: 0.5 },
  ]);
  assert.deepEqual([s.ship.sailTrim, s.ship.reef], [0.4, 0.5]);
  step(s, {}, [{ type: "trim", value: 0.4 }]);
  assert.equal(s.ship.sailTrim, 0.4);
  step(s, {}, [
    { type: "trim", value: 1e9 },
    { type: "reef", value: -3 },
  ]);
  assert.deepEqual([s.ship.sailTrim, s.ship.reef], [TRIM_LIMIT, 0]);
  step(s, {}, [
    { type: "trim", value: -1e9 },
    { type: "reef", value: 7 },
  ]);
  assert.deepEqual([s.ship.sailTrim, s.ship.reef], [-TRIM_LIMIT, 1]);
});

test("unusable trim and reef values leave the sail unchanged", () => {
  for (const value of [Number.NaN, Infinity, -Infinity, "0.5", null, undefined, {}]) {
    const s = createState();
    step(s, {}, [
      { type: "trim", value: 0.3 },
      { type: "reef", value: 0.6 },
    ]);
    step(s, {}, [
      { type: "trim", value },
      { type: "reef", value },
    ]);
    assert.deepEqual([s.ship.sailTrim, s.ship.reef], [0.3, 0.6], String(value));
  }
});

test("a trim or reef command matches setting the sail directly", () => {
  const sailing = () => {
    const s = createState();
    s.ship.wind.set(5, 0, -3);
    toggleHelm(s);
    return s;
  };
  assertSameAsWrappers({
    setup: sailing,
    actions: {
      0: [
        [
          (s) => {
            s.ship.sailTrim = 0.6;
          },
          { type: "trim", value: 0.6 },
        ],
      ],
      40: [
        [
          (s) => {
            s.ship.reef = 0.5;
          },
          { type: "reef", value: 0.5 },
        ],
      ],
    },
    input: (t) => ({ thrust: t < 30 ? 0.4 : 0, steer: 0.2 }),
    ticks: 160,
  });
});

test("commands whose rules are not met do nothing", () => {
  const reference = createState();
  reference.player.grounded = false;
  const s = createState();
  s.player.grounded = false;
  step(reference);
  step(s, {}, [{ type: "helm", active: true }, { type: "climb" }]);
  assert.equal(wire(s), wire(reference)); // no helm while airborne, no ladder nearby
  const far = createState();
  step(far, {}, [{ type: "grapple", anchor: { fixed: [0, 0, 80] } }]);
  assert.equal(far.player.rope, null); // beyond the 24 m line
});

test("malformed commands are ignored without throwing", () => {
  const bad = [
    null,
    7,
    "helm",
    {},
    { type: "constructor" },
    { type: "__proto__" },
    { type: "helm" },
    { type: "helm", active: "true" },
    { type: "moor", active: 1 },
    { type: "teleport", to: [0, 99, 0] },
    { type: "grapple" },
    { type: "grapple", anchor: 2 },
    { type: "grapple", anchor: -1 },
    { type: "grapple", anchor: 0.5 },
    { type: "grapple", anchor: { fixed: { x: 1, y: 2, z: 3 } } },
    { type: "grapple", anchor: { fixed: [Number.NaN, 2, 3] } },
    { type: "grapple", anchor: { fixed: [1, 2] } },
    { type: "grapple", anchor: { local: [0, 1, 0], part: "toString" } },
    { type: "grapple", anchor: { local: [0, 1, 0], part: "nowhere" } },
    { type: "grapple", anchor: { local: [0, Infinity, 0] } },
  ];
  assert.deepEqual(readCommands(bad, createState().ship.parts, 2), []);
  const reference = createState();
  const s = createState();
  step(reference);
  step(s, {}, bad);
  assert.equal(wire(s), wire(reference));
  for (const list of [undefined, null, {}, "helm"]) {
    const t = createState();
    step(t, {}, list);
    assert.equal(t.tick, 1);
  }
});

test("commands are read-only: frozen lists replay the same and are never changed", () => {
  const deepFreeze = (value) => {
    if (value && typeof value === "object") {
      for (const inner of Object.values(value)) deepFreeze(inner);
      Object.freeze(value);
    }
    return value;
  };
  const stream = [
    [{ type: "grapple", anchor: { fixed: [1, 4, 6] } }],
    [{ type: "grapple", anchor: { local: [0, 3, 0], part: "mast" } }],
    [{ type: "release" }, { type: "helm", active: true }],
  ];
  const frozen = deepFreeze(structuredClone(stream));
  const before = JSON.stringify(frozen);
  const a = createState();
  const b = createState();
  for (let t = 0; t < 90; t++) {
    const at = t % 30 === 0 ? t / 30 : -1;
    step(a, { x: 0.5 }, at >= 0 ? stream[at] : []);
    step(b, { x: 0.5 }, at >= 0 ? frozen[at] : []);
    assert.equal(wire(b), wire(a));
  }
  assert.equal(JSON.stringify(frozen), before);
});

test("a snapshot at tick N replays with the commands stamped N and later", () => {
  const stream = [
    { tick: 10, type: "grapple", anchor: 0 },
    { tick: 60, type: "grapple", anchor: 1 },
    { tick: 140, type: "release" },
  ];
  const at = (tick) => stream.filter((c) => c.tick === tick);
  const input = (tick) => ({ x: tick % 50 < 25 ? 1 : -1, reel: tick < 100 ? -1 : 0 });
  const a = createState();
  for (let t = 0; t < 45; t++) step(a, input(a.tick), at(a.tick));
  const b = restore(JSON.parse(wire(a)));
  assert.equal(b.tick, 45);
  for (let t = 0; t < 150; t++) {
    step(a, input(a.tick), at(a.tick));
    step(b, input(b.tick), at(b.tick));
    assert.equal(wire(b), wire(a));
  }
  assert.equal(a.player.rope, null);
});
