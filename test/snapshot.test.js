import assert from "node:assert/strict";
import test from "node:test";
import { createState, step, toggleHelm } from "../src/sim.js";
import { restore, snapshot } from "../src/snapshot.js";

// Fly a while so the snapshot captures a non-trivial moving state.
function flownState() {
  const s = createState();
  toggleHelm(s);
  for (let i = 0; i < 90; i++) step(s, { thrust: 1, steer: 0.3, lift: 1 });
  return s;
}

test("a snapshot is plain JSON with no Vector3 or live references", () => {
  const snap = snapshot(flownState());
  // If anything non-plain (a Vector3, a function, a live part ref) leaked in,
  // a JSON round trip would change the object.
  assert.deepEqual(JSON.parse(JSON.stringify(snap)), snap);
});

test("restore is the inverse of snapshot for captured state", () => {
  const snap = snapshot(flownState());
  assert.deepEqual(snapshot(restore(snap)), snap);
});

test("a restored ship replays identically to the original (reconnect fidelity)", () => {
  const original = flownState();
  const restored = restore(snapshot(original));
  // Drive both forward with the same inputs; an authoritative server restoring
  // a snapshot must land on the same pose the original would.
  for (let i = 0; i < 120; i++) {
    const input = { thrust: 1, steer: -0.2 };
    step(original, input);
    step(restored, input);
  }
  assert.ok(original.ship.pos.distanceTo(restored.ship.pos) < 1e-9);
  assert.ok(original.ship.vel.distanceTo(restored.ship.vel) < 1e-9);
  assert.ok(Math.abs(original.ship.yaw - restored.ship.yaw) < 1e-9);
});

test("a walking player's pose and flags replay identically after restore", () => {
  const original = createState();
  for (let i = 0; i < 40; i++) step(original, { x: 1, z: 0.5 });
  const restored = restore(snapshot(original));
  for (let i = 0; i < 40; i++) {
    const input = { z: 1, jump: i === 0 };
    step(original, input);
    step(restored, input);
  }
  assert.ok(original.player.pos.distanceTo(restored.player.pos) < 1e-9);
  assert.ok(original.player.vel.distanceTo(restored.player.vel) < 1e-9);
  assert.equal(original.player.grounded, restored.player.grounded);
});

test("the starter ship's parts survive the round trip intact", () => {
  const snap = snapshot(createState());
  const restored = restore(snap);
  assert.deepEqual(restored.ship.parts, createState().ship.parts);
});
