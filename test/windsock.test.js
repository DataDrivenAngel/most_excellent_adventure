import assert from "node:assert/strict";
import test from "node:test";
import { WIND } from "../src/aero.js";
import { createState, install, step } from "../src/sim.js";
import { MAX_STRETCH, mastWindsockPose, REST_STRETCH, windsockPose } from "../src/windsock.js";
import { Vector3 } from "../vendor/three.core.min.js";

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

// The sock on the mast shows the apparent wind at its mount, in the ship's
// frame: angle 0 streams toward the bow, +PI/2 toward starboard. A ship-like
// plain object is enough; the sim's Vector3 fields read the same way.
const ship = ({ wind = { x: 6, z: 0 }, vel = { x: 0, z: 0 }, yaw = 0, turn = 0 } = {}) => ({
  wind: { y: 0, ...wind },
  vel: { y: 0, ...vel },
  yaw,
  turn,
});

test("at rest the mast sock shows the true wind", () => {
  assert.deepEqual(mastWindsockPose(ship()), windsockPose({ x: 6, z: 0 }));
});

test("the mast sock streams downwind whichever way the ship points", () => {
  // Bow toward -z (yaw PI/2): a wind toward +x blows to starboard.
  const pose = mastWindsockPose(ship({ yaw: Math.PI / 2 }));
  near(pose.angle, Math.PI / 2);
  near(pose.stretch, windsockPose({ x: 6, z: 0 }).stretch);
  // Bow toward -x, head to wind: the sock streams straight aft.
  near(Math.abs(mastWindsockPose(ship({ yaw: Math.PI })).angle), Math.PI);
});

test("running dead downwind at wind speed the mast sock goes limp", () => {
  const pose = mastWindsockPose(ship({ vel: { x: 6, z: 0 } }));
  assert.equal(pose.stretch, REST_STRETCH);
  assert.ok(Number.isFinite(pose.angle));
  // Half the wind's speed leaves half the stretch above rest.
  const half = mastWindsockPose(ship({ vel: { x: 3, z: 0 } }));
  near(half.stretch - REST_STRETCH, (windsockPose({ x: 6, z: 0 }).stretch - REST_STRETCH) / 2);
});

test("beating upwind the apparent wind swings forward and freshens", () => {
  // Heading 45 degrees off a wind toward +x, sailing at 0.5 m/s along the bow.
  const heading = (3 * Math.PI) / 4; // atan2(z, x) frame; the sim's yaw is its negative
  const vel = { x: 0.5 * Math.cos(heading), z: 0.5 * Math.sin(heading) };
  const sailing = mastWindsockPose(ship({ yaw: -heading, vel }));
  const anchored = mastWindsockPose(ship({ yaw: -heading }));
  // The sock streams aft of the bow, on the side away from the wind.
  near(anchored.angle, -heading);
  // The wind comes from further forward, so the sock lies further aft.
  assert.ok(Math.abs(sailing.angle) > Math.abs(anchored.angle) + 0.01);
  assert.ok(sailing.stretch > anchored.stretch);
});

test("a non-finite ship state leaves the mast sock limp, never NaN", () => {
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
    for (const s of [
      ship({ yaw: bad }),
      ship({ turn: bad }),
      ship({ vel: { x: bad, z: 0 } }),
      ship({ wind: { x: 6, z: bad } }),
    ])
      assert.deepEqual(mastWindsockPose(s), { angle: 0, stretch: REST_STRETCH });
  }
});

test("the starter's sock reads the sim's own state: less wind on a downwind run", () => {
  const state = createState();
  state.ship.wind.set(WIND.x, 0, WIND.z);
  const draft = structuredClone(state.ship.parts);
  draft.port = { type: "empty", health: 100 };
  draft.starboard = { type: "empty", health: 100 };
  install(state, draft, false);
  const before = mastWindsockPose(state.ship);
  assert.deepEqual(before, windsockPose(state.ship.wind));
  for (let i = 0; i < 600; i++) step(state, {});
  const after = mastWindsockPose(state.ship);
  assert.ok(state.ship.vel.x > 0.3, `ship speed ${state.ship.vel.x}`);
  assert.ok(after.stretch < before.stretch);
  assert.ok(Number.isFinite(after.angle));
});

test("an offset mount on a turning, yawed ship sees its own swing", () => {
  // Expected value worked out in the world frame with Vector3: the mount's
  // world offset is the local point turned yaw about +Y, its velocity is the
  // hull's plus (0, turn, 0) x offset, and the sock shows the air back in the
  // ship's frame.
  const up = new Vector3(0, 1, 0);
  const mount = { x: 2.5, y: 6.5, z: -1.5 };
  for (const [yaw, turn] of [
    [0.7, 0.9],
    [-2.3, -0.6],
  ]) {
    const s = ship({ wind: { x: 6, z: 1 }, vel: { x: 0.4, z: -0.2 }, yaw, turn });
    const offset = new Vector3(mount.x, 0, mount.z).applyAxisAngle(up, yaw);
    const motion = new Vector3(0, turn, 0).cross(offset).add(new Vector3(0.4, 0, -0.2));
    const air = new Vector3(6, 0, 1).sub(motion).applyAxisAngle(up, -yaw);
    const expected = windsockPose({ x: air.x, z: air.z });
    const pose = mastWindsockPose(s, mount);
    near(pose.angle, expected.angle);
    near(pose.stretch, expected.stretch);
    // The swing matters here: the same ship seen at the turn axis differs.
    const axis = mastWindsockPose(s);
    assert.ok(
      Math.abs(axis.angle - expected.angle) + Math.abs(axis.stretch - expected.stretch) > 0.05,
    );
  }
});

test("a still or broken state gives the exact rest pose at any yaw", () => {
  for (const yaw of [2, -2, 0.5]) {
    for (const s of [
      ship({ yaw, vel: { x: Number.NaN, z: 0 } }),
      { ...ship({ yaw }), turn: undefined },
      ship({ yaw, wind: { x: 0, z: 0 } }),
    ])
      assert.deepEqual(mastWindsockPose(s), { angle: 0, stretch: REST_STRETCH }, `yaw ${yaw}`);
  }
});
