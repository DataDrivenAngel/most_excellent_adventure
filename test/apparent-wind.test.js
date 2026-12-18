import assert from "node:assert/strict";
import test from "node:test";
import { apparentWindAt } from "../src/aero.js";

// The apparent wind at a sail or sock mount: the true wind minus the mount's
// own horizontal velocity, which is the hull's velocity plus the ship's turn
// rate times the mount's offset from the ship's origin.

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} !~= ${b}`);
const still = { x: 0, z: 0 };

test("a still mount at the turn axis sees the true wind", () => {
  assert.deepEqual(apparentWindAt({ x: 6, z: -2 }, still, 0, still), { x: 6, z: -2 });
});

test("the hull's velocity is taken off the wind", () => {
  const a = apparentWindAt({ x: 6, z: 0 }, { x: 6, z: 0 }, 0, still);
  near(a.x, 0);
  near(a.z, 0);
  const b = apparentWindAt({ x: 6, z: 0 }, { x: -1, z: 0.5 }, 0, still);
  near(b.x, 7);
  near(b.z, -0.5);
});

test("turning moves an offset mount, so its wind changes", () => {
  // A positive turn raises yaw. A mount 2 m forward then swings toward -z at
  // 2 m/s per rad/s, so its wind gains +z; a mount 3 m to starboard swings
  // toward +x and meets less of a +x wind.
  const bow = apparentWindAt({ x: 6, z: 0 }, still, 0.5, { x: 2, z: 0 });
  near(bow.x, 6);
  near(bow.z, 1);
  const beam = apparentWindAt({ x: 6, z: 0 }, still, 0.5, { x: 0, z: 3 });
  near(beam.x, 4.5);
  near(beam.z, 0);
});

test("the turn term matches the motion of a point fixed on a turning ship", () => {
  // The sim turns the ship by yaw += turn * dt and maps a local point to the
  // world by rotating it yaw about +Y: x' = x cos + z sin, z' = -x sin + z cos.
  const world = (yaw, p) => ({
    x: p.x * Math.cos(yaw) + p.z * Math.sin(yaw),
    z: -p.x * Math.sin(yaw) + p.z * Math.cos(yaw),
  });
  const local = { x: 1.7, z: -2.4 };
  const yaw = 0.8;
  const turn = 0.9;
  const dt = 1e-6;
  const a = world(yaw, local);
  const b = world(yaw + turn * dt, local);
  const motion = { x: (b.x - a.x) / dt, z: (b.z - a.z) / dt };
  const apparent = apparentWindAt({ x: 0, z: 0 }, still, turn, a);
  near(apparent.x, -motion.x, 1e-5);
  near(apparent.z, -motion.z, 1e-5);
});

test("any non-finite or missing input gives zero wind, never NaN", () => {
  const good = [{ x: 6, z: 0 }, { x: 1, z: 1 }, 0.3, { x: 2, z: 1 }];
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, undefined, null, "1"]) {
    for (let i = 0; i < good.length; i++) {
      const args = good.slice();
      args[i] = typeof good[i] === "number" ? bad : { ...good[i], z: bad };
      assert.deepEqual(apparentWindAt(...args), { x: 0, z: 0 }, `argument ${i} = ${bad}`);
      args[i] = bad;
      assert.deepEqual(apparentWindAt(...args), { x: 0, z: 0 }, `argument ${i} = ${bad}`);
    }
  }
});
