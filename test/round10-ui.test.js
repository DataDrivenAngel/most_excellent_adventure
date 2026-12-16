import assert from "node:assert/strict";
import test from "node:test";
import { bare, cell, piece } from "../src/hull.js";
import { liftStatus } from "../src/lift-readout.js";
import { repairPart } from "../src/parts.js";
import { formatTrial } from "../src/trial-format.js";

test("repairPart restores one part to full health and leaves the rest alone", () => {
  const parts = bare();
  parts[cell(1, 0)] = { ...piece("tile", 1, 0), health: 40 };
  parts[cell(2, 0)] = { ...piece("tile", 2, 0), health: 55 };
  repairPart(parts, cell(1, 0));
  assert.equal(parts[cell(1, 0)].health, 100);
  assert.equal(parts[cell(2, 0)].health, 55); // untouched
  assert.equal(parts.hull.health, 100);
});

test("repairPart ignores an unknown id without throwing", () => {
  const parts = bare();
  assert.doesNotThrow(() => repairPart(parts, "nope"));
  assert.equal(parts.hull.health, 100);
});

test("the refit lift check flags an overweight lift-borne design", () => {
  const parts = bare();
  parts[cell(1, 0)] = piece("liftLight", 1, 0); // one light lift pod
  const light = liftStatus(parts);
  assert.ok(light.capacity > 0);
  assert.equal(light.within, true); // bare frame + one pod is within lift

  // Pile cargo into a crate until the loaded weight exceeds the pod's capacity.
  parts[cell(0, 1)] = { ...piece("crate", 0, 1), contents: [{ item: "ore", qty: 40 }] };
  const heavy = liftStatus(parts);
  assert.equal(heavy.capacity, light.capacity); // same pod
  assert.ok(heavy.weight > heavy.capacity);
  assert.equal(heavy.within, false); // overweight -> the refit warns before Apply
});

test("formatTrial reads trial time and docking speed defensively", () => {
  assert.equal(formatTrial(12.34, undefined), "trial 12.3 s");
  assert.equal(formatTrial(undefined, 2.1), "dock 2.1 m/s");
  assert.equal(formatTrial(5, 1.5), "trial 5.0 s · dock 1.5 m/s");
  assert.equal(formatTrial(undefined, undefined), ""); // blank until the slice sets them
  assert.equal(formatTrial(Number.NaN, Number.POSITIVE_INFINITY), "");
});
