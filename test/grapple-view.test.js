import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { grappleAction } from "../src/grapple-controls.js";
import { anchor, createState } from "../src/sim.js";
import { Box3, Group, Matrix4, Object3D, Vector3 } from "../vendor/three.module.min.js";

const shot = await import("../src/grapple-shot.js").catch(() => ({}));
const view = await import("../src/grapple-view.js").catch(() => ({}));

// The grapple cord and hook, read from the rope and never written to it. The
// view module loads softly, so each test fails on its own assertion while it is
// missing. No WebGL: the scene graph is plain Three.js objects.

const START = 40;
const hand = new Vector3(0.3, 1.4, -0.2);
const far = new Vector3(9.1, 6.2, -14.7);
const other = new Vector3(-6, 3, 8);
const distance = hand.distanceTo(far);

function rope(point, length = distance + 2) {
  return { index: { fixed: { x: point.x, y: point.y, z: point.z } }, length, pull: 0.78 };
}

function close(a, b, label, eps = 1e-9) {
  assert.ok(a.distanceTo(b) < eps, `${label}: ${a.toArray()} vs ${b.toArray()}`);
}

function matrices(mesh) {
  return Array.from({ length: mesh.count }, (_, i) => {
    const m = new Matrix4();
    mesh.getMatrixAt(i, m);
    return m.elements.slice();
  });
}

function hookTip(v) {
  v.hook.updateMatrixWorld(true);
  return new Vector3().setFromMatrixPosition(v.hook.matrixWorld);
}

// The cord game.js drew before the hook flew, written out from its rule: 12
// segments from the anchor to the hand, each a unit cylinder moved, stretched
// and turned onto its piece of the curve, sagging by half the slack.
function todaysCord(point, end, length) {
  const segment = new Object3D();
  const up = new Vector3(0, 1, 0);
  const sag = Math.max(0, length - end.distanceTo(point)) * 0.5;
  const out = [];
  let start = point;
  for (let i = 0; i < 12; i++) {
    const t = (i + 1) / 12;
    const next = point.clone().lerp(end, t);
    next.y -= 4 * t * (1 - t) * sag;
    const dir = next.clone().sub(start);
    segment.position.lerpVectors(start, next, 0.5);
    segment.scale.y = dir.length() + 0.002;
    segment.quaternion.setFromUnitVectors(up, dir.normalize());
    segment.updateMatrix();
    // An instanced mesh stores each matrix as 32-bit floats.
    out.push(Array.from(new Float32Array(segment.matrix.elements)));
    start = next;
  }
  return out;
}

test("the cord and a small hook are built once and hidden with no rope", () => {
  const scene = new Group();
  const v = view.makeGrappleView(scene);
  const count = scene.children.length;
  v.update(null, null, hand, START);
  assert.equal(v.cord.visible, false);
  assert.equal(v.hook.visible, false);
  v.update(rope(far), far, hand, START);
  v.update(null, null, hand, START + 1);
  assert.equal(v.cord.visible, false, "the cord goes with the rope");
  assert.equal(v.hook.visible, false, "the hook goes with the rope");
  assert.equal(scene.children.length, count, "meshes are built once");
  assert.equal(v.cord.count, 12, "the cord keeps its 12 segments");
  assert.equal(v.cord.geometry.parameters.radiusTop, 0.014);
  assert.equal(v.cord.material.color.getHex(), 0xffc764);
  const parts = [];
  v.hook.traverse((o) => o.isMesh && parts.push(o));
  assert.ok(parts.length >= 2 && parts.length <= 4, `${parts.length} hook parts`);
  v.hook.position.set(0, 0, 0);
  v.hook.quaternion.identity();
  const size = new Box3().setFromObject(v.hook).getSize(new Vector3());
  const longest = Math.max(size.x, size.y, size.z);
  assert.ok(longest >= 0.2 && longest <= 0.4, `hook ${longest} m`);
});

test("a new rope's hook starts at the hand, flies, and lands on the anchor", () => {
  const v = view.makeGrappleView(new Group());
  const time = shot.flightTime(distance);
  v.update(rope(far), far, hand, START);
  assert.equal(v.hook.visible, true);
  assert.equal(v.cord.visible, true);
  close(hookTip(v), hand, "first frame");
  v.update(rope(far), far, hand, START + time / 2);
  close(hookTip(v), hand.clone().lerp(far, 0.5), "half way", 1e-6);
  v.update(rope(far), far, hand, START + time);
  close(hookTip(v), far, "landing");
  v.update(rope(far), far, hand, START + 5);
  close(hookTip(v), far, "rests at the anchor");
  assert.equal(v.hook.visible, true, "the hook stays while the rope lasts");
});

test("in flight the cord runs from the hand to the hook", () => {
  const v = view.makeGrappleView(new Group());
  v.update(rope(far), far, hand, START);
  v.update(rope(far), far, hand, START + shot.flightTime(distance) * 0.3);
  const ends = matrices(v.cord).map((e) => new Vector3(e[12], e[13], e[14]));
  const tip = hookTip(v);
  for (const mid of ends) assert.ok(mid.distanceTo(hand) < tip.distanceTo(hand) + 1e-9);
  assert.ok(ends[0].distanceTo(hand) < ends[11].distanceTo(hand), "segment 0 is at the hand");
});

test("the hook points along its travel and never passes the anchor", () => {
  const v = view.makeGrappleView(new Group());
  const travel = far.clone().sub(hand).normalize();
  for (const t of [0.4, 1]) {
    v.update(rope(far), far, hand, START);
    v.update(rope(far), far, hand, START + shot.flightTime(distance) * t);
    const axis = new Vector3(0, 1, 0).applyQuaternion(v.hook.quaternion);
    assert.ok(axis.dot(travel) > 0.999, `t ${t}: axis ${axis.toArray()}`);
    v.hook.updateMatrixWorld(true);
    const box = new Box3().setFromObject(v.hook);
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const reach = new Vector3(x, y, z).sub(hand).dot(travel);
          assert.ok(reach <= distance + 0.2, `t ${t}: corner ${reach} past ${distance}`);
        }
    v.update(null, null, hand, START);
  }
});

test("once landed the cord is drawn exactly as before the hook flew", () => {
  for (const length of [distance + 3, distance, 1]) {
    const v = view.makeGrappleView(new Group());
    const r = rope(far, length);
    v.update(r, far, hand, START);
    for (const after of [shot.flightTime(distance), 0.5, 7]) {
      v.update(r, far, hand, START + after);
      assert.deepEqual(matrices(v.cord), todaysCord(far, hand, length), `${length} m +${after}`);
    }
  }
});

test("a switch to another anchor starts a new shot; the same anchor does not", () => {
  const v = view.makeGrappleView(new Group());
  v.update(rope(far), far, hand, START);
  v.update(rope(far), far, hand, START + 1);
  close(hookTip(v), far, "landed on the first anchor");
  v.update(rope(other), other, hand, START + 2);
  close(hookTip(v), hand, "a switch fires from the hand");
  const time = shot.flightTime(hand.distanceTo(other));
  v.update(rope(other), other, hand, START + 2 + time);
  close(hookTip(v), other, "and lands on the new anchor");
  // A copy of the same target (a JSON round trip, a nudge under the sim's
  // same-anchor distance) is not a new shot.
  const nudged = JSON.parse(JSON.stringify(rope(other)));
  nudged.index.fixed.x += 0.2;
  v.update(nudged, other, hand, START + 3);
  close(hookTip(v), other, "the same anchor stays landed");
});

test("a ring on the moving ship is hit where it is on each frame", () => {
  const v = view.makeGrappleView(new Group());
  const ring = { index: 0, length: 20, pull: 0.78 };
  const time = shot.flightTime(distance);
  const at = (s) => far.clone().add(new Vector3(3 * s, 0, -2 * s));
  let last = 0;
  for (let i = 0; i <= 12; i++) {
    const t = (i / 8) * time;
    const point = at(t);
    v.update(ring, point, hand, START + t);
    const tip = hookTip(v);
    const fraction =
      tip.clone().sub(hand).dot(point.clone().sub(hand)) / hand.distanceToSquared(point);
    assert.ok(fraction >= last - 1e-12 && fraction <= 1 + 1e-12, `frame ${i}: ${fraction}`);
    last = fraction;
    if (t >= time) close(tip, point, `frame ${i} sits on the ring`);
  }
});

test("a paused clock draws the same frame", () => {
  const v = view.makeGrappleView(new Group());
  v.update(rope(far), far, hand, START);
  const t = START + shot.flightTime(distance) * 0.4;
  v.update(rope(far), far, hand, t);
  const cord = matrices(v.cord);
  v.hook.updateMatrixWorld(true);
  const hook = v.hook.matrixWorld.clone();
  v.update(rope(far), far, hand, t);
  v.hook.updateMatrixWorld(true);
  assert.deepEqual(matrices(v.cord), cord);
  assert.deepEqual(v.hook.matrixWorld.elements, hook.elements);
});

test("a zero-length rope draws no NaN", () => {
  const v = view.makeGrappleView(new Group());
  const r = rope(hand, 0);
  for (const t of [START, START + 0.01, START + 1]) {
    v.update(r, hand.clone(), hand, t);
    v.hook.updateMatrixWorld(true);
    for (const e of matrices(v.cord).flat()) assert.ok(Number.isFinite(e), `cord at ${t}`);
    for (const e of v.hook.matrixWorld.elements) assert.ok(Number.isFinite(e), `hook at ${t}`);
  }
});

test("hide only hides; a frame with no rope forgets the shot", () => {
  const v = view.makeGrappleView(new Group());
  v.update(rope(far), far, hand, START);
  v.update(rope(far), far, hand, START + 1);
  v.hide();
  assert.equal(v.cord.visible, false);
  assert.equal(v.hook.visible, false);
  v.update(null, null, hand, START + 2);
  v.update(rope(far), far, hand, START + 3);
  close(hookTip(v), hand, "a rope after a frame with none fires afresh");
});

test("a settled rope hidden for some frames (the refit preview) does not fire again", () => {
  const v = view.makeGrappleView(new Group());
  v.update(rope(far), far, hand, START);
  v.update(rope(far), far, hand, START + 1);
  for (let i = 0; i < 30; i++) v.hide();
  v.update(rope(far), far, hand, START + 9);
  assert.equal(v.hook.visible, true);
  assert.equal(v.cord.visible, true);
  close(hookTip(v), far, "the hook sits on the anchor on the first frame back");
});

test("the view never writes to the rope", () => {
  const v = view.makeGrappleView(new Group());
  const r = rope(far);
  const before = JSON.stringify(r);
  for (const t of [START, START + 0.05, START + 1]) v.update(r, far, hand, t);
  assert.equal(JSON.stringify(r), before);
});

test("same anchor means what the grapple button means by it", () => {
  const targets = [
    0,
    1,
    { fixed: { x: 1, y: 2, z: 3 } },
    { fixed: { x: 2, y: 2, z: 3 } },
    { fixed: { x: 4, y: 2, z: 3 } },
    // Exactly on and just inside the 1.5 m same-anchor distance from the first.
    { fixed: { x: 2.5, y: 2, z: 3 } },
    { fixed: { x: 2.4999, y: 2, z: 3 } },
    { local: { x: 0, y: 1, z: 0 } },
    { local: { x: 0, y: 1, z: 1 } },
    { local: { x: 0, y: 1, z: 0 }, part: "hull" },
    { local: { x: 0, y: 1, z: 3 }, part: "hull" },
    { local: { x: 0, y: 1, z: 1.5 }, part: "hull" },
    { local: { x: 0, y: 1, z: 1.4999 }, part: "hull" },
    { local: { x: 0, y: 1, z: 0 }, part: "sail" },
  ];
  for (const a of targets)
    for (const b of targets) {
      const press = grappleAction({
        button: "grapple",
        phase: "down",
        tethered: true,
        current: a,
        target: b,
      });
      assert.equal(view.sameAnchor(a, b), press === "release", JSON.stringify([a, b]));
    }
});

test("ropeAnchor is the sim's anchor point, or null with no rope", () => {
  const s = createState();
  assert.equal(view.ropeAnchor(s.ship, null), null);
  const r = { index: 1, length: 10, pull: 0 };
  assert.deepEqual(view.ropeAnchor(s.ship, r).toArray(), anchor(s.ship, 1).toArray());
});

test("render draws the rope through the grapple view and keeps no copy", () => {
  const source = readFileSync(resolve(import.meta.dirname, "../src/game.js"), "utf8");
  const imported = source.match(/import\s*\{([^}]*)\}\s*from\s*"\.\/grapple-view\.js"/);
  assert.ok(imported, "game.js imports from ./grapple-view.js");
  const names = imported[1].split(",").map((n) => n.trim());
  assert.ok(names.includes("makeGrappleView") && names.includes("ropeAnchor"), names.join(", "));
  assert.equal(source.match(/makeGrappleView\(scene\)/g)?.length, 1, "built once");
  const render = source.slice(source.indexOf("function render()"));
  const body = render.slice(0, render.indexOf("\n}\n"));
  assert.match(body, /grappleView\.update\(\s*p\.rope,\s*ropeAnchor\(ship, p\.rope\),/);
  assert.match(body, /state\.time,?\s*\)/);
  assert.match(body, /grappleView\.hide\(\)/, "the refit preview hides the rope");
  assert.doesNotMatch(source, /cordSegment|line\.visible|setMatrixAt/);
  assert.doesNotMatch(body, /\bsag\b|p\.rope\.length - /);
});

test("a clock that runs backwards draws the rope landed and never fires again", () => {
  const v = view.makeGrappleView(new Group());
  const r = () => JSON.parse(JSON.stringify(rope(far)));
  v.update(r(), far, hand, 100);
  for (let t = 0; t < 100; t += 0.25) {
    v.update(r(), far, hand, t);
    close(hookTip(v), far, `settled at ${t}`);
  }
  v.update(r(), far, hand, 99.99);
  for (const t of [100, 100.05, 100.1, 100.15, 100.2]) {
    v.update(r(), far, hand, t);
    close(hookTip(v), far, `still on the anchor at ${t}`);
  }
});

test("the launcher is the glove in first person and the arm's hand in third", () => {
  const v = view.makeGrappleView(new Group());
  const arm = new Object3D();
  arm.position.set(2, 1, -3);
  arm.rotation.set(0.3, -1.1, 0.2);
  arm.updateMatrixWorld(true);
  const glove = new Object3D();
  glove.position.set(-1, 1.5, 0.5);
  glove.rotation.set(-0.4, 0.7, 0);
  glove.updateMatrixWorld(true);
  // The hand offsets game.js has used since the first grapple: the end of the
  // third-person arm, and the palm of the first-person glove.
  const third = new Vector3(0, -0.55, 0).applyMatrix4(arm.matrixWorld);
  const first = new Vector3(0, 0.169, 0.079).applyMatrix4(glove.matrixWorld);
  const out = v.launcher(true, arm, glove);
  close(out, third, "third person");
  assert.equal(v.launcher(false, arm, glove), out, "one reused vector, no allocation");
  close(out, first, "first person");
});

test("render passes the launcher for the camera it draws from", () => {
  const source = readFileSync(resolve(import.meta.dirname, "../src/game.js"), "utf8");
  const render = source.slice(source.indexOf("function render()"));
  const body = render.slice(0, render.indexOf("\n}\n"));
  assert.match(body, /const outside =/);
  assert.match(body, /gloves\.visible = !outside;/);
  assert.match(body, /grappleView\.launcher\(outside, arm, glove\),\s*state\.time,?\s*\)/);
  assert.doesNotMatch(body, /localToWorld\(new T\.Vector3/, "no hand vector built per frame");
});

test("a rope with no anchor point draws nothing and throws nothing", () => {
  const v = view.makeGrappleView(new Group());
  v.update(rope(far), far, hand, START);
  v.update(rope(far), null, hand, START + 0.01);
  assert.equal(v.cord.visible, false);
  assert.equal(v.hook.visible, false);
  v.update(rope(far), far, hand, START + 0.02);
  close(hookTip(v), hand, "the rope's return fires afresh");
});

test("a hand or anchor point that is not finite hides the view", () => {
  const bad = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (const value of bad)
    for (const which of ["hand", "at"]) {
      const v = view.makeGrappleView(new Group());
      v.update(rope(far), far, hand, START);
      const point = (which === "hand" ? hand : far).clone();
      point.y = value;
      const h = which === "hand" ? point : hand;
      const at = which === "at" ? point : far;
      v.update(rope(far), at, h, START + 0.05);
      assert.equal(v.cord.visible, false, `${which} ${value}: cord`);
      assert.equal(v.hook.visible, false, `${which} ${value}: hook`);
      v.update(rope(far), far, hand, START + 1);
      close(hookTip(v), far, `${which} ${value}: one bad frame does not fire again`);
    }
});
