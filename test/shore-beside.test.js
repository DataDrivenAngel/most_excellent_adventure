import assert from "node:assert/strict";
import test from "node:test";
import { mooringPrompt } from "../src/moor-prompt.js";
import { createState, mooringCheck, setAltitudeTarget, step, toggleHelm } from "../src/sim.js";
import { groundAt, islands } from "../src/terrain.js";

// A shore berth lies beside an island, never over it: a ship whose origin has
// the island's top under it is refused that shore, with the reason a ship out
// of reach gets. A bow or a wing reaching over the rim is fine.

// The island whose top is under (x, z), or -1 over open air. groundAt can miss
// on a wedge seam, so this can only under-report an origin over a top.
const islandUnder = (x, z) =>
  groundAt(x, z) === null
    ? -1
    : islands.findIndex((land) => Math.hypot(x - land.x, z - land.z) < land.r * 1.3);
const anchorIsland = (p) =>
  islands.findIndex((land) => Math.hypot(p.x - land.x, p.z - land.z) < land.r * 1.3);

test("hovering 3.5 m over island 1's top, the shore is never offered", () => {
  const s = createState();
  const top = groundAt(-14, -50);
  s.ship.pos.set(-14, top + 3.5, -50);
  s.ship.altitude = top + 3.5;
  s.ship.yaw = Math.PI;
  toggleHelm(s);
  setAltitudeTarget(s, top + 3.5);
  let over = 0;
  for (let t = 0; t < 900; t++) {
    step(s, { thrust: 0.25 });
    const check = mooringCheck(s);
    const label = `tick ${t} at ${s.ship.pos.x.toFixed(2)}, ${s.ship.pos.z.toFixed(2)}`;
    if (islandUnder(s.ship.pos.x, s.ship.pos.z) !== 1) continue;
    over++;
    assert.equal(check.ok, false, label);
    assert.notEqual(check.kind, "shore", label);
    assert.notEqual(mooringPrompt(s, check, false), "G · Moor at the shore", label);
  }
  assert.ok(over > 200, `${over} ticks over the top`);
});

test("on every island, no ok shore check has the origin over that island's top", () => {
  let ok = 0;
  let beside = 0;
  for (const [index, land] of islands.entries()) {
    const reach = land.r * 1.3 + 9;
    for (let x = land.x - reach; x <= land.x + reach; x += 2.5)
      for (let z = land.z - reach; z <= land.z + reach; z += 2.5) {
        const under = islandUnder(x, z);
        const ground = groundAt(x, z) ?? land.y;
        for (const dy of [-2, 0, 2])
          for (const yaw of [0, Math.PI / 2]) {
            const s = createState();
            s.ship.pos.set(x, ground + dy, z);
            s.ship.yaw = yaw;
            const check = mooringCheck(s);
            if (!check.ok || check.kind !== "shore") continue;
            ok++;
            const tied = anchorIsland(check.anchor);
            const label = `island ${index} at ${x.toFixed(1)}, ${z.toFixed(1)} dy ${dy} yaw ${yaw}`;
            assert.notEqual(under, tied, `${label}: tied to the island under it`);
            if (under === -1) beside++;
          }
      }
  }
  assert.ok(ok > 1000 && beside === ok, `${ok} ok, ${beside} beside`);
});
