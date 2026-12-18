import assert from "node:assert/strict";
import test from "node:test";
import { dockContact } from "../src/contact.js";
import { cell, example } from "../src/hull.js";
import {
  attach,
  createState,
  install,
  moor,
  setAltitudeTarget,
  step,
  toggleHelm,
} from "../src/sim.js";
import { docks } from "../src/terrain.js";

// Cross-feature check: a dock strike breaks the part the player is roped to
// while an altitude hold is set and debris from an earlier break is still in
// flight. Everything must stay finite and JSON-clean, and a second run must be
// identical. Fixed inputs only.

const HELM = cell(-2, 0);
const ENGINE = cell(-2, 2);

function nonFinite(value, path = "state", seen = new Set()) {
  if (typeof value === "number") return Number.isFinite(value) ? null : `${path}=${value}`;
  if (value === undefined) return `${path} is undefined`;
  if (!value || typeof value !== "object" || seen.has(value)) return null;
  seen.add(value);
  for (const [k, v] of Object.entries(value)) {
    const bad = nonFinite(v, `${path}.${k}`, seen);
    if (bad) return bad;
  }
  return null;
}

function run() {
  const s = createState();
  install(s, example(false), true);
  setAltitudeTarget(s, 2);
  s.ship.parts[ENGINE].health = 0;
  step(s, {});
  const shed = s.ship.debris.length;
  assert.ok(shed > 0, "fixture: debris in flight");
  attach(s, { local: { x: 0, y: 0.5, z: 0 }, part: HELM });
  assert.equal(s.player.rope?.index.part, HELM, "fixture: roped to the helm");
  for (let i = 0; i < 10; i++) step(s, {});
  s.ship.parts[HELM].health = 1;
  const dock = docks[0];
  s.ship.pos.set(dock.x + 3, dock.y, dock.z);
  s.ship.vel.set(-8, 0, 0);
  s.ship.yaw = 0;
  assert.equal(dockContact(s.ship)?.part, HELM, "fixture: the helm takes the strike");
  step(s, {});
  const after = {
    helm: Object.hasOwn(s.ship.parts, HELM),
    rope: s.player.rope,
    impact: s.ship.impact && { part: s.ship.impact.part, type: s.ship.impact.type },
    debris: s.ship.debris.length,
    hold: s.ship.altitudeTarget,
    shed,
  };
  const trace = [];
  for (let i = 0; i < 600; i++) {
    step(s, {});
    const bad = nonFinite(s);
    assert.equal(bad, null, `tick ${i}: ${bad}`);
    const json = JSON.stringify(s);
    assert.deepEqual(JSON.parse(json), JSON.parse(JSON.stringify(JSON.parse(json))));
    if (i % 60 === 0) trace.push(json);
  }
  return { after, trace, end: JSON.stringify(s) };
}

test("a dock strike breaking the roped part, with a hold and debris in flight, stays clean", () => {
  const { after } = run();
  assert.equal(after.helm, false, "the struck helm broke away");
  assert.equal(after.rope, null, "the rope let go of the lost part");
  assert.deepEqual(after.impact, { part: HELM, type: "helm" });
  assert.ok(after.debris > after.shed, "the helm joined the debris");
  assert.equal(after.hold, 2, "the hold survives the strike");
});

test("the cross-feature run is identical the second time", () => {
  const a = run();
  const b = run();
  assert.deepEqual(b.trace, a.trace);
  assert.equal(b.end, a.end);
});

// From a berth: a throttle cast-off, out of the berth episode, back to the dock
// roped to the helm with debris in flight, and a strike that breaks the helm.
function fromBerth() {
  const s = createState();
  install(s, example(false), true);
  assert.equal(moor(s), true, "fixture: berthed");
  toggleHelm(s);
  setAltitudeTarget(s, 2);
  s.ship.parts[ENGINE].health = 0;
  step(s, {});
  const shed = s.ship.debris.length;
  step(s, { thrust: -1 });
  const castOff = s.ship.moored === null;
  s.ship.pos.set(docks[0].x + 12, docks[0].y, docks[0].z);
  s.ship.vel.set(0, 0, 0);
  for (let i = 0; i < 40; i++) step(s, {});
  toggleHelm(s);
  attach(s, { local: { x: 0, y: 0.5, z: 0 }, part: HELM });
  const roped = s.player.rope?.index.part === HELM;
  s.ship.parts[HELM].health = 1;
  s.ship.pos.set(docks[0].x + 3, docks[0].y, docks[0].z);
  s.ship.vel.set(-8, 0, 0);
  s.ship.yaw = 0;
  step(s, {});
  const after = { castOff, roped, helm: Object.hasOwn(s.ship.parts, HELM), rope: s.player.rope };
  Object.assign(after, {
    type: s.ship.impact?.type,
    grew: s.ship.debris.length > shed,
    hold: s.ship.altitudeTarget,
  });
  for (let i = 0; i < 600; i++) {
    step(s, { thrust: 1, lift: 1 });
    const bad = nonFinite(s);
    assert.equal(bad, null, `tick ${i}: ${bad}`);
  }
  const end = JSON.stringify(s);
  assert.equal(JSON.stringify(JSON.parse(end)), end, "JSON-clean");
  return { after, end };
}

test("a throttle cast-off, then a dock strike breaking the roped helm, stays clean and repeats", () => {
  const a = fromBerth();
  assert.deepEqual(a.after, {
    castOff: true,
    roped: true,
    helm: false,
    rope: null,
    type: "helm",
    grew: true,
    hold: 2,
  });
  assert.equal(fromBerth().end, a.end);
});
