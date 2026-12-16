import assert from "node:assert/strict";
import test from "node:test";
import {
  angleOfAttack,
  apparentSpeed,
  apparentWind,
  sailDrag,
  sailLift,
  WIND,
} from "../src/aero.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} !~= ${b}`);

test("apparent wind is the steady wind minus the sail mount's own velocity", () => {
  const wind = { x: 6, z: 0 };
  // Head-on: moving toward the wind adds the speeds at the mount.
  assert.deepEqual(apparentWind(wind, { x: -4, z: 0 }), { x: 10, z: 0 });
  // Following: running with the wind subtracts them.
  assert.deepEqual(apparentWind(wind, { x: 4, z: 0 }), { x: 2, z: 0 });
  // A crosswise motion turns into a crosswise apparent-wind component.
  assert.deepEqual(apparentWind(wind, { x: 0, z: 3 }), { x: 6, z: -3 });
});

test("apparent speed is the magnitude of the apparent-wind vector", () => {
  assert.equal(apparentSpeed({ x: 3, z: 4 }), 5);
  assert.equal(apparentSpeed({ x: 0, z: 0 }), 0);
});

test("angle of attack is zero along the heading and +/-PI/2 across it", () => {
  near(angleOfAttack({ x: 5, z: 0 }, 0), 0);
  near(angleOfAttack({ x: 0, z: 5 }, 0), Math.PI / 2);
  near(angleOfAttack({ x: 0, z: -5 }, 0), -Math.PI / 2);
  // Rotating the heading onto the wind cancels the angle.
  near(angleOfAttack({ x: 0, z: 5 }, Math.PI / 2), 0);
});

test("angle of attack wraps into [-PI, PI]", () => {
  // Raw difference is 3 - (-3) = 6 rad; it must wrap to 6 - 2*PI.
  const aoa = angleOfAttack({ x: Math.cos(3), z: Math.sin(3) }, -3);
  near(aoa, 6 - 2 * Math.PI);
  assert.ok(aoa >= -Math.PI && aoa <= Math.PI);
});

test("sail lift peaks near 45 degrees and vanishes at 0 and 90", () => {
  const area = 20;
  const speed = 8;
  near(sailLift(speed, 0, area, 1.4), 0);
  near(sailLift(speed, Math.PI / 2, area, 1.4), 0);
  const peak = sailLift(speed, Math.PI / 4, area, 1.4);
  assert.ok(peak > 0);
  for (const aoa of [0.1, 0.5, 1.0, 1.4]) {
    assert.ok(sailLift(speed, aoa, area, 1.4) <= peak + 1e-9);
  }
});

test("sail drag is greatest dead-downwind and falls to zero head-to-wind, even in sign", () => {
  // Updated for the running-sail model: drag now follows (1 + cos aoa)/2, so it
  // peaks dead-downwind (aoa 0, sail square to the breeze) and vanishes
  // head-to-wind (aoa +/-PI). This intentionally replaces the old sin^2(aoa)
  // curve, which gave zero drag dead-downwind and so no running drive.
  const area = 20;
  const speed = 8;
  near(sailDrag(speed, Math.PI, area, 1.2), 0); // head-to-wind: the sail flags
  const peak = sailDrag(speed, 0, area, 1.2); // dead-downwind: the sail is square
  assert.ok(peak > 0);
  let prev = peak + 1;
  for (let i = 0; i <= 10; i++) {
    const aoa = (i / 10) * Math.PI; // sweep 0 -> PI
    const d = sailDrag(speed, aoa, area, 1.2);
    assert.ok(d <= prev + 1e-12); // monotonically falling as the bow comes up to the wind
    prev = d;
  }
  // Even in aoa: the side the wind blows from does not change the magnitude.
  near(sailDrag(speed, -0.7, area, 1.2), sailDrag(speed, 0.7, area, 1.2));
});

test("lift and drag scale with the square of the apparent speed", () => {
  const area = 15;
  const aoa = Math.PI / 5;
  near(sailLift(10, aoa, area, 1.4), 4 * sailLift(5, aoa, area, 1.4));
  near(sailDrag(10, aoa, area, 1.1), 4 * sailDrag(5, aoa, area, 1.1));
});

test("the default wind is a constant non-zero horizontal vector", () => {
  assert.equal(typeof WIND.x, "number");
  assert.equal(typeof WIND.z, "number");
  assert.ok(apparentSpeed(WIND) > 0);
});
