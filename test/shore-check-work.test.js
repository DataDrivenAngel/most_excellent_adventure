import assert from "node:assert/strict";
import test from "node:test";
import { example } from "../src/hull.js";
import { createState, install, mooringCheck } from "../src/sim.js";
import { groundAt, islands } from "../src/terrain.js";

// The screen reads the mooring check every frame, and most frames are flown
// far from any shore. Where no island's rim can be in shore reach, the check
// answers before any hull work: it reads no part's type there. A getter on
// each part counts the reads; beside a shore it must count some.

function counted(state) {
  let reads = 0;
  for (const part of Object.values(state.ship.parts)) {
    let type = part.type;
    Object.defineProperty(part, "type", {
      get: () => {
        reads++;
        return type;
      },
      set: (value) => {
        type = value;
      },
      enumerable: true,
      configurable: true,
    });
  }
  return () => reads;
}

// Off island 1's rim on its east side, in shore reach of either hull.
function besideIsland1() {
  const land = islands[1];
  const a = Math.PI / 32;
  let rim = 0;
  while (
    groundAt(land.x + (rim + 0.05) * Math.cos(a), land.z + (rim + 0.05) * Math.sin(a)) !== null
  )
    rim += 0.05;
  const top = groundAt(land.x + (rim - 1) * Math.cos(a), land.z + (rim - 1) * Math.sin(a));
  return [land.x + (rim + 4.5) * Math.cos(a), top + 1, land.z + (rim + 4.5) * Math.sin(a)];
}

test("far from every island the check reads no part; beside a shore it does", () => {
  const places = [
    ["open sky", [200, 0, 200], true],
    ["60 m out from island 3", [60, 0, 60], true],
    ["beside island 1", besideIsland1(), false],
  ];
  for (const [hull, fit] of [
    ["starter", () => {}],
    ["wide custom hull", (s) => install(s, example(true), true)],
  ])
    for (const [where, pos, far] of places) {
      const label = `${hull}, ${where}`;
      const plain = createState();
      fit(plain);
      plain.ship.pos.set(...pos);
      const watched = createState();
      fit(watched);
      watched.ship.pos.set(...pos);
      const reads = counted(watched);
      const check = mooringCheck(watched);
      assert.deepEqual(check, mooringCheck(plain), label);
      if (far) {
        assert.equal(check.reason, "far", label);
        assert.equal(reads(), 0, `${label}: ${reads()} part reads`);
      } else {
        assert.equal(check.kind, "shore", label);
        assert.ok(reads() > 0, `${label}: the getter counted nothing`);
      }
    }
});
