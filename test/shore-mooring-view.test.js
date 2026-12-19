import assert from "node:assert/strict";
import test from "node:test";
import { mooringButton, mooringPrompt } from "../src/moor-prompt.js";
import { ANCHOR_LIFT, dockPost, mooringLine, STARTER_CLEATS } from "../src/mooring-layout.js";
import { makeMooringView } from "../src/mooring-view.js";
import { anchor, createState, moor, mooringCheck } from "../src/sim.js";
import { docks, groundAt } from "../src/terrain.js";
import { Group, Vector3 } from "../vendor/three.module.min.js";

// What a shore berth looks like: the rope runs to an anchor lying on the ground
// at the shore anchor, there is no berth circle, and the prompt says it is the
// shore.

const json = (value) => JSON.stringify(value);
const home = docks[0];

// Beside island 0, outside dock 0's berth: the shore is in reach.
function nearShore() {
  const s = createState();
  s.ship.pos.set(home.x + 5, home.y, home.z + 3);
  s.piloting = true;
  return s;
}

function shoreMoored() {
  const s = nearShore();
  assert.equal(moor(s), true);
  assert.equal(s.ship.moored.kind, "shore");
  return s;
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test("moored at a shore the line runs from the nearest cleat to the anchor on the ground", () => {
  const s = shoreMoored();
  const line = mooringLine(s);
  assert.ok(line, "no line at the shore");
  assert.equal(line.dock, null);
  const tie = s.ship.moored.anchor;
  assert.deepEqual(line.to, { x: tie.x, y: groundAt(tie.x, tie.z) + ANCHOR_LIFT, z: tie.z });
  const cleats = STARTER_CLEATS.map((c) => anchor(s.ship, { local: new Vector3(c.x, c.y, c.z) }));
  const nearest = Math.min(...cleats.map((c) => distance(c, line.to)));
  assert.ok(Math.abs(line.length - nearest) < 1e-9);
  assert.ok(Math.abs(distance(line.from, line.to) - line.length) < 1e-9);
  assert.deepEqual(JSON.parse(json(line)), line);
});

test("a dock berth keeps the post top as its stored anchor; its line ends on the ground and names the dock", () => {
  const s = createState();
  assert.equal(moor(s), true);
  const post = dockPost(0);
  assert.deepEqual(s.ship.moored.anchor, { x: post.x, y: post.y + post.height, z: post.z });
  const line = mooringLine(s);
  assert.equal(line.dock, 0);
  assert.equal(line.to.y, groundAt(line.to.x, line.to.z) + ANCHOR_LIFT);
});

test("a berth saved before shores (no kind, no anchor) ties as a dock berth does", () => {
  const s = createState();
  assert.equal(moor(s), true);
  const fresh = mooringLine(s);
  s.ship.moored = { x: s.ship.moored.x, y: s.ship.moored.y, z: s.ship.moored.z };
  assert.deepEqual(mooringLine(s), fresh);
});

test("a shore berth with a broken anchor gives no line and never throws", () => {
  for (const spoil of [
    (m) => {
      m.anchor = null;
    },
    (m) => {
      m.anchor = { x: Number.NaN, y: 0, z: 0 };
    },
    (m) => {
      m.anchor = { ...m.anchor, y: Number.NaN };
    },
    (m) => {
      m.anchor = { ...m.anchor, y: Number.NEGATIVE_INFINITY };
    },
    (m) => {
      m.anchor = "post";
    },
  ]) {
    const s = shoreMoored();
    spoil(s.ship.moored);
    assert.equal(mooringLine(s), null);
  }
});

test("shore-moored, the rope and the anchor show, every berth circle hides and nothing is added", () => {
  const scene = new Group();
  const v = makeMooringView(scene);
  const count = v.group.children.length;
  const s = shoreMoored();
  const before = json(s);
  v.update(s);
  assert.equal(json(s), before, "the view wrote state");
  assert.equal(v.rope.visible, true);
  assert.equal(v.anchor.visible, true);
  assert.ok(v.rings.every((ring) => !ring.visible));
  assert.equal(v.lamps.length, docks.length);
  assert.equal(v.group.children.length, count);
});

test("in reach of a shore the prompt says so; the button still reads Moor", () => {
  const s = nearShore();
  const check = mooringCheck(s);
  assert.equal(check.kind, "shore");
  assert.equal(mooringPrompt(s, check, false), "G · Moor at the shore");
  assert.equal(mooringPrompt(s, check, true), "Moor at the shore");
  assert.equal(mooringButton(s, check), "Moor");
  const dock = createState();
  dock.piloting = true;
  assert.equal(mooringPrompt(dock, mooringCheck(dock), false), "G · Moor");
});

test("too fast or too high beside a shore, the prompt says why", () => {
  const fast = nearShore();
  fast.ship.vel.set(3.5, 0, 0);
  assert.equal(mooringPrompt(fast, mooringCheck(fast), false), "Too fast to moor · S brakes");
  const high = nearShore();
  high.ship.pos.y += 6;
  assert.equal(mooringPrompt(high, mooringCheck(high), false), "Too high to moor");
});
