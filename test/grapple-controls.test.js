import assert from "node:assert/strict";
import test from "node:test";
import * as controls from "../src/grapple-controls.js";
import { createState } from "../src/sim.js";

const {
  GRAPPLE_MODE_KEY,
  SAME_ANCHOR_METRES,
  grappleAction,
  loadGrappleMode,
  parseGrappleMode,
  saveGrappleMode,
} = controls;

// What a grapple or primary button press does, decided without a browser.
// game.js maps right click and F to "grapple", left click to "primary", and the
// touch Grapple button to "grapple", then carries out the returned action.

const fixed = (x, y = 0, z = 0) => ({ fixed: { x, y, z } });
const local = (x, part) => ({ local: { x, y: 0, z: 0 }, ...(part ? { part } : {}) });
function act(over) {
  return grappleAction({
    button: "grapple",
    phase: "down",
    tethered: false,
    current: null,
    target: null,
    mode: "toggle",
    ...over,
  });
}

test("the whole grapple-button table, in both modes", () => {
  for (const mode of ["toggle", "hold"]) {
    // Not tethered: a press attaches to a valid target and otherwise does nothing.
    assert.equal(act({ mode, target: 0 }), "attach");
    assert.equal(act({ mode, target: 1 }), "attach");
    assert.equal(act({ mode, target: fixed(3) }), "attach");
    assert.equal(act({ mode, target: local(1, "c1") }), "attach");
    assert.equal(act({ mode, target: null }), "none");
    // Tethered: a press on a different target switches straight to it.
    const on = { mode, tethered: true, current: 0 };
    assert.equal(act({ ...on, target: 1 }), "switch");
    assert.equal(act({ ...on, target: fixed(3) }), "switch");
    assert.equal(act({ ...on, target: 0 }), "release");
    assert.equal(act({ ...on, target: null }), "release");
    // A button release ends the rope only in Hold.
    for (const tethered of [false, true])
      for (const target of [null, 0, fixed(3)])
        assert.equal(
          act({ mode, phase: "up", tethered, current: tethered ? 1 : null, target }),
          mode === "hold" && tethered ? "release" : "none",
          `${mode} up tethered ${tethered}`,
        );
  }
});

test("a surface counts as the current anchor within SAME_ANCHOR_METRES", () => {
  assert.equal(SAME_ANCHOR_METRES, 1.5);
  const on = { tethered: true, current: fixed(10, 2, -4) };
  assert.equal(act({ ...on, target: fixed(10.5, 2.5, -4) }), "release");
  assert.equal(act({ ...on, target: fixed(10 + SAME_ANCHOR_METRES + 0.01, 2, -4) }), "switch");
  const part = { tethered: true, current: local(0, "c1") };
  assert.equal(act({ ...part, target: { ...local(0.4, "c1"), type: "tile" } }), "release");
  assert.equal(act({ ...part, target: local(0.4, "c2") }), "switch");
  assert.equal(act({ ...part, target: local(0.4) }), "switch");
  assert.equal(act({ tethered: true, current: local(0), target: local(1) }), "release");
  // A ring and a surface are never the same anchor.
  assert.equal(act({ tethered: true, current: 0, target: fixed(0) }), "switch");
  assert.equal(act({ tethered: true, current: fixed(0), target: 0 }), "switch");
});

test("the primary button reels in while tethered and is reserved otherwise", () => {
  const primary = (over) => act({ button: "primary", ...over });
  for (const mode of ["toggle", "hold"]) {
    assert.equal(primary({ mode, tethered: true, current: 0 }), "reel-in");
    assert.equal(primary({ mode, tethered: true, current: 0, target: 1 }), "reel-in");
    assert.equal(primary({ mode }), "primary");
    assert.equal(primary({ mode, target: 0 }), "primary");
    for (const tethered of [false, true])
      assert.equal(primary({ mode, phase: "up", tethered }), "reel-stop");
  }
});

test("unknown buttons, phases and garbage do nothing", () => {
  assert.equal(act({ button: "middle", target: 0 }), "none");
  assert.equal(act({ phase: "held", target: 0 }), "none");
  assert.equal(grappleAction({}), "none");
  assert.equal(grappleAction(), "none");
  // An unknown mode reads as Toggle.
  assert.equal(act({ mode: "sticky", phase: "up", tethered: true, current: 0 }), "none");
});

test("the actions are a fixed set of plain strings", () => {
  const seen = new Set();
  for (const button of ["grapple", "primary"])
    for (const phase of ["down", "up"])
      for (const mode of ["toggle", "hold"])
        for (const tethered of [false, true])
          for (const target of [null, 0, 1, fixed(5)])
            seen.add(act({ button, phase, mode, tethered, current: tethered ? 0 : null, target }));
  assert.deepEqual([...seen].sort(), [
    "attach",
    "none",
    "primary",
    "reel-in",
    "reel-stop",
    "release",
    "switch",
  ]);
});

test("the mode setting reads defensively and defaults to Toggle", () => {
  assert.equal(parseGrappleMode("hold"), "hold");
  for (const bad of ["toggle", "HOLD", " hold", "", null, undefined, 1, {}, "__proto__"])
    assert.equal(parseGrappleMode(bad), "toggle", String(bad));
});

test("the mode is stored under one namespaced key and storage failures are harmless", () => {
  assert.equal(GRAPPLE_MODE_KEY, "skylark.settings.grapple");
  const data = new Map();
  const storage = {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
  };
  assert.equal(loadGrappleMode(storage), "toggle");
  saveGrappleMode(storage, "hold");
  assert.deepEqual([...data], [[GRAPPLE_MODE_KEY, "hold"]]);
  assert.equal(loadGrappleMode(storage), "hold");
  saveGrappleMode(storage, "nonsense");
  assert.equal(data.get(GRAPPLE_MODE_KEY), "toggle");
  data.set(GRAPPLE_MODE_KEY, "{garbage");
  assert.equal(loadGrappleMode(storage), "toggle");
  const broken = {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("full");
    },
  };
  assert.equal(loadGrappleMode(broken), "toggle");
  assert.doesNotThrow(() => saveGrappleMode(broken, "hold"));
  assert.equal(loadGrappleMode(undefined), "toggle");
});

test("the mode is a client preference, not simulation state", () => {
  const text = JSON.stringify(createState());
  assert.equal(/grapple|toggle|"hold"/i.test(text), false);
});
