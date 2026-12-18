import assert from "node:assert/strict";
import test from "node:test";
import { isTargetValid } from "../src/grapple-candidates.js";
import { example } from "../src/hull.js";
import { attach, createState, install } from "../src/sim.js";
import { rockHidesRings, sightWhileMoving } from "./.helpers/grapple-sight.js";

// Grapple targeting on the starter against an independent sampled sight test,
// while the ship moves, turns and banks and the player stands on the deck or on
// an island; the skiff is in grapple-sight-skiff.test.js, so node runs the two
// in parallel. Hostile targets parsed from JSON must never be valid, attach, or
// throw. Seeded PRNG only.

test("starter: ring sight and reach hold while the ship moves, turns and banks", () => {
  sightWhileMoving(null);
});

test("starter: from island tops, rings behind rock are never in sight", () => {
  rockHidesRings(null);
});

const HOSTILE = [
  '"0"',
  "1.5",
  "-1",
  "2",
  "1e21",
  "null",
  "true",
  "[]",
  "[0]",
  "{}",
  '{"fixed":null}',
  '{"fixed":[1,2,3]}',
  '{"fixed":{"x":"1","y":0,"z":0}}',
  '{"fixed":{"x":1e309,"y":0,"z":0}}',
  '{"__proto__":{"fixed":{"x":0,"y":0,"z":0}}}',
  '{"local":{"x":0,"y":0,"z":0},"part":"__proto__"}',
  '{"local":{"x":0,"y":0,"z":0},"part":"constructor"}',
  '{"local":{"x":0,"y":0,"z":0},"part":"hasOwnProperty"}',
  '{"local":{"x":0,"y":0,"z":0},"part":["hull"]}',
  '{"local":{"x":0,"y":0,"z":0},"part":null}',
  '{"local":{"x":0,"y":0,"z":0},"part":"nope"}',
  '{"local":"0,0,0","part":"hull"}',
  '{"local":{"x":0,"y":0},"part":"hull"}',
  '{"fixed":{"x":1000,"y":0,"z":0}}',
];

test("hostile grapple targets parsed from JSON are never valid and never attach", () => {
  for (const hull of [null, () => example(false)]) {
    const s = createState();
    if (hull) install(s, hull(), true);
    const before = JSON.stringify(s);
    for (const raw of HOSTILE) {
      const target = JSON.parse(raw);
      assert.equal(isTargetValid(s, target), false, raw);
      attach(s, target);
      assert.equal(s.player.rope, null, raw);
    }
    assert.equal(JSON.stringify(s), before, "a refused target changes nothing");
  }
});
