import assert from "node:assert/strict";
import test from "node:test";
import { dockImpact } from "../src/contact.js";
import { damage } from "../src/parts.js";
import { createState, moor } from "../src/sim.js";
import { docks, nearestDock } from "../src/terrain.js";

// Pins moor() to the rule it had before mooringCheck existed. oldMoor is that
// function copied verbatim (limits 2 m/s and 4 m), so any change in what moor()
// decides, damages or writes shows up as a state difference.
function oldMoor(state) {
  const { ship } = state;
  const dock = nearestDock(ship.pos.x, ship.pos.z);
  if (!dock) return false;
  const reach = Math.hypot(ship.pos.x - dock.x, ship.pos.z - dock.z);
  if (reach > dock.r || Math.abs(ship.pos.y - dock.y) > 4) return false;
  if (ship.vel.length() > 2) {
    const hit = dockImpact(ship, dock);
    if (hit && hit.speed > 1) damage(ship.parts, hit);
    return false;
  }
  ship.dockingSpeed = ship.vel.length();
  ship.trialRunning = false;
  ship.moored = { x: ship.pos.x, y: ship.pos.y, z: ship.pos.z };
  ship.vel.setScalar(0);
  ship.turn = 0;
  return true;
}

function placed(x, y, z, speed, startMoored) {
  const s = createState();
  s.ship.pos.set(x, y, z);
  s.ship.vel.set(speed * 0.8, speed * 0.36, -speed * 0.48); // |vel| = speed
  s.ship.turn = 0.3;
  s.ship.trialRunning = true;
  if (startMoored) s.ship.moored = { x: 0, y: 0, z: 0 };
  return s;
}

test("moor() decides, damages and berths exactly as the original rule", () => {
  const offsets = [-6, -4.01, -4, -2.83, 0, 2.83, 3.99, 4, 6];
  const heights = [-5, -4.01, -4, -1, 0, 3.99, 4, 4.01, 9];
  const speeds = [0, 1.5, 2, 2.01, 4, 9];
  const origins = [...docks.map((d) => [d.x, d.z]), [15.5, 4.5], [200, -80]];
  let cases = 0;
  let berthed = 0;
  let damaged = 0;
  for (const [ox, oz] of origins)
    for (const dx of offsets)
      for (const dz of offsets)
        for (const y of heights)
          for (const speed of speeds)
            for (const startMoored of [false, true]) {
              const actual = placed(ox + dx, y, oz + dz, speed, startMoored);
              const expected = placed(ox + dx, y, oz + dz, speed, startMoored);
              const result = moor(actual);
              assert.equal(result, oldMoor(expected));
              assert.equal(JSON.stringify(actual), JSON.stringify(expected));
              cases++;
              if (result) berthed++;
              if (Object.values(actual.ship.parts).some((p) => p.health < 100)) damaged++;
            }
  // The sweep must exercise every branch, or agreement would prove little.
  assert.ok(cases > 10000 && berthed > 100 && damaged > 50, `${cases}/${berthed}/${damaged}`);
});
