import assert from "node:assert/strict";
import test from "node:test";
import { bare, cell, piece } from "../src/hull.js";
import { LIFT, loadWeight } from "../src/lift.js";
import { liftPods, liftStatus } from "../src/lift-readout.js";
import { stats } from "../src/parts.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

test("liftPods lists only lift pods, as {type, health}", () => {
  const parts = bare();
  parts[cell(1, 0)] = piece("lift", 1, 0);
  parts[cell(-1, 0)] = piece("liftLight", -1, 0);
  parts[cell(0, 1)] = piece("tile", 0, 1); // not a lift pod
  const pods = liftPods(parts).sort((a, b) => a.type.localeCompare(b.type));
  assert.deepEqual(pods, [
    { type: "lift", health: 100 },
    { type: "liftLight", health: 100 },
  ]);
});

test("liftStatus sums installed capacity and weighs the whole draft", () => {
  const parts = bare();
  parts[cell(1, 0)] = piece("lift", 1, 0);
  parts[cell(-1, 0)] = piece("liftLight", -1, 0);
  const s = liftStatus(parts);
  assert.equal(s.capacity, LIFT.lift + LIFT.liftLight);
  near(s.weight, loadWeight(stats(parts).mass));
  near(s.remaining, s.capacity - s.weight);
  assert.equal(s.within, s.capacity >= s.weight);
  assert.equal(s.within, true); // 22 kN holds a light frame
});

test("with no lift pods the capacity is zero and a real craft is over limit", () => {
  const parts = bare();
  parts[cell(1, 0)] = piece("tile", 1, 0);
  const s = liftStatus(parts);
  assert.equal(s.capacity, 0);
  assert.ok(s.weight > 0);
  assert.equal(s.within, false);
  near(s.remaining, -s.weight);
});

test("a damaged pod lifts less", () => {
  const parts = bare();
  parts[cell(1, 0)] = { ...piece("lift", 1, 0), health: 50 };
  assert.equal(liftStatus(parts).capacity, LIFT.lift / 2);
});

test("cargo in a crate raises the weight and eats into the spare lift", () => {
  const base = bare();
  base[cell(1, 0)] = piece("lift", 1, 0);
  base[cell(0, 1)] = piece("crate", 0, 1); // empty crate
  const empty = liftStatus(base);

  const loaded = structuredClone(base);
  loaded[cell(0, 1)].contents = [{ item: "ore", qty: 2 }]; // 2 x 40 kg
  const full = liftStatus(loaded);

  assert.equal(empty.capacity, full.capacity); // same pods
  assert.ok(full.weight > empty.weight);
  near(full.weight - empty.weight, loadWeight(80)); // 2 ore at 40 kg each
  near(full.remaining, empty.remaining - loadWeight(80));
});
