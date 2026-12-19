import assert from "node:assert/strict";
import test from "node:test";
import { LIFT, liftCapacity, loadWeight, remainingLift, withinLiftLimit } from "../src/lift.js";

test("capacity sums the rated force of each lift module at full health", () => {
  const modules = [
    { type: "lift", health: 100 },
    { type: "liftLight", health: 100 },
  ];
  assert.equal(liftCapacity(modules), LIFT.lift + LIFT.liftLight);
});

test("a module at 50 health contributes half its rated force", () => {
  assert.equal(liftCapacity([{ type: "lift", health: 50 }]), LIFT.lift / 2);
});

test("an unknown type contributes nothing and health is clamped to [0,100]", () => {
  assert.equal(liftCapacity([{ type: "sail", health: 100 }]), 0);
  assert.equal(liftCapacity([{ type: "lift", health: 150 }]), LIFT.lift); // over 100 clamps
  assert.equal(liftCapacity([{ type: "lift", health: -20 }]), 0); // below 0 clamps
});

test("an empty module list has zero capacity", () => {
  assert.equal(liftCapacity([]), 0);
});

test("loadWeight is mass times g, with g defaulting to 9.81", () => {
  assert.equal(loadWeight(100), 981);
  assert.equal(loadWeight(100, 10), 1000); // the caller's own g is used
  assert.equal(loadWeight(0), 0);
});

test("remainingLift is capacity minus weight, and goes negative when overloaded", () => {
  assert.equal(remainingLift(14000, 9000), 5000);
  assert.equal(remainingLift(8000, 9000), -1000);
});

test("withinLiftLimit is true when capacity meets or exceeds weight, false otherwise", () => {
  assert.equal(withinLiftLimit(14000, 9000), true);
  assert.equal(withinLiftLimit(9000, 9000), true); // exactly equal still lifts
  assert.equal(withinLiftLimit(8000, 9000), false);
});

test("unreadable health or type contributes nothing instead of poisoning the total", () => {
  const intact = { type: "lift", health: 100 };
  for (const health of [Number.NaN, Infinity, -Infinity, undefined, null, "50"])
    assert.equal(liftCapacity([{ type: "lift", health }, intact]), LIFT.lift);
  for (const type of ["toString", "constructor", "__proto__", undefined])
    assert.equal(liftCapacity([{ type, health: 100 }, intact]), LIFT.lift);
});
