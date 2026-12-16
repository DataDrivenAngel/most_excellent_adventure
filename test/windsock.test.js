import assert from "node:assert/strict";
import test from "node:test";
import { MAX_STRETCH, REST_STRETCH, windsockPose } from "../src/windsock.js";

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test("zero or absent wind gives the rest pose", () => {
  for (const w of [{ x: 0, y: 0, z: 0 }, {}, undefined]) {
    const pose = windsockPose(w);
    assert.equal(pose.angle, 0);
    assert.equal(pose.stretch, REST_STRETCH);
  }
});

test("wind along each axis maps to the downwind heading", () => {
  near(windsockPose({ x: 1, z: 0 }).angle, 0);
  near(windsockPose({ x: 0, z: 1 }).angle, Math.PI / 2);
  near(windsockPose({ x: -1, z: 0 }).angle, Math.PI);
  near(windsockPose({ x: 0, z: -1 }).angle, -Math.PI / 2);
  near(windsockPose({ x: 1, z: 1 }).angle, Math.PI / 4); // a diagonal splits its axes
});

test("the vertical component does not swing or stretch the sock", () => {
  near(windsockPose({ x: 1, y: 9, z: 0 }).angle, 0);
  near(windsockPose({ x: 1, y: 9, z: 0 }).stretch, windsockPose({ x: 1, z: 0 }).stretch);
});

test("stronger wind stretches the sock, clamped at the maximum", () => {
  const light = windsockPose({ x: 2, z: 0 }).stretch;
  const fresh = windsockPose({ x: 6, z: 0 }).stretch;
  assert.ok(fresh > light);
  assert.ok(light > REST_STRETCH);
  assert.equal(windsockPose({ x: 1000, z: 0 }).stretch, MAX_STRETCH);
  assert.ok(windsockPose({ x: 6, z: 8 }).stretch <= MAX_STRETCH); // magnitude 10, clamped
});
