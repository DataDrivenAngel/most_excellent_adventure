import assert from "node:assert/strict";
import test from "node:test";
import { createState, moor, mooringCheck } from "../src/sim.js";
import { docks, nearestDock } from "../src/terrain.js";

// Pins moor() to the rule it had before mooringCheck existed, as changed by the
// dock contact fix: a too-fast moor no longer deals damage (dock damage comes
// from contact in step), so every refused moor changes nothing. oldMoor is that
// function (limits 2 m/s and 4 m), plus the founder's lastDock record, so any
// change in what moor() decides or writes shows up as a state difference.
function oldMoor(state) {
  const { ship } = state;
  const dock = nearestDock(ship.pos.x, ship.pos.z);
  if (!dock) return false;
  const reach = Math.hypot(ship.pos.x - dock.x, ship.pos.z - dock.z);
  if (reach > dock.r || Math.abs(ship.pos.y - dock.y) > 4) return false;
  if (ship.vel.length() > 2) return false;
  ship.dockingSpeed = ship.vel.length();
  ship.trialRunning = false;
  ship.moored = { x: ship.pos.x, y: ship.pos.y, z: ship.pos.z };
  ship.castOffArmed = false;
  ship.vel.setScalar(0);
  ship.turn = 0;
  ship.dockContact = { dock: docks.indexOf(dock), clear: 0, struck: 0, berthed: true };
  ship.lastDock = docks.indexOf(dock);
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

test("moor() decides and berths exactly as the original rule, and a refusal writes nothing", () => {
  const offsets = [-6, -4.01, -4, -2.83, 0, 2.83, 3.99, 4, 6];
  const heights = [-5, -4.01, -4, -1, 0, 3.99, 4, 4.01, 9];
  const speeds = [0, 1.5, 2, 2.01, 4, 9];
  const origins = [...docks.map((d) => [d.x, d.z]), [15.5, 4.5], [200, -80]];
  let cases = 0;
  let berthed = 0;
  let fast = 0;
  for (const [ox, oz] of origins)
    for (const dx of offsets)
      for (const dz of offsets)
        for (const y of heights)
          for (const speed of speeds)
            for (const startMoored of [false, true]) {
              const actual = placed(ox + dx, y, oz + dz, speed, startMoored);
              const expected = placed(ox + dx, y, oz + dz, speed, startMoored);
              const { reason } = mooringCheck(actual);
              const result = moor(actual);
              assert.equal(result, oldMoor(expected));
              assert.equal(JSON.stringify(actual), JSON.stringify(expected));
              cases++;
              if (result) berthed++;
              if (!result)
                assert.equal(
                  JSON.stringify(actual),
                  JSON.stringify(placed(ox + dx, y, oz + dz, speed, startMoored)),
                );
              if (reason === "fast") fast++;
            }
  // The sweep must exercise every branch, or agreement would prove little.
  assert.ok(cases > 10000 && berthed > 100 && fast > 50, `${cases}/${berthed}/${fast}`);
});
