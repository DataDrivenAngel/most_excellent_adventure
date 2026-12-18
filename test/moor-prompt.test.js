import assert from "node:assert/strict";
import test from "node:test";
import { createState, moor, mooringCheck, step } from "../src/sim.js";
import { docks } from "../src/terrain.js";

// The module may not exist yet; load it softly so each row fails on its own.
const words = await import("../src/moor-prompt.js").catch(() => ({}));

const home = docks[0];

// Offsets run south of dock 0 (toward -z): island 0's shore is in reach east,
// west and north of the dock, and these rows are about the dock alone.
function helm(dx, dy, speed = 0) {
  const s = createState();
  s.ship.pos.set(home.x, home.y + dy, home.z - dx);
  s.ship.vel.set(speed, 0, 0);
  s.piloting = true;
  return s;
}

function prompt(state, touch) {
  return words.mooringPrompt(state, mooringCheck(state), touch);
}

test("at the helm and moored, the prompt says how to cast off", () => {
  const s = helm(0, 0);
  assert.equal(moor(s), true);
  step(s, {}); // a neutral helm tick arms the throttle cast-off
  assert.equal(prompt(s, false), "G · Cast off (or throttle up)");
  assert.equal(prompt(s, true), "Throttle up to cast off");
});

test("while keys from the approach are still held, the prompt offers only G", () => {
  const s = helm(0, 0);
  assert.equal(moor(s), true);
  step(s, { thrust: 1 });
  assert.notEqual(s.ship.moored, null);
  assert.equal(prompt(s, false), "G · Cast off");
  assert.equal(prompt(s, true), "Let go, then throttle up to cast off");
});

test("at the helm, slow and in reach of a dock, the prompt offers to moor", () => {
  const s = helm(2, 1, 1);
  assert.equal(prompt(s, false), "G · Moor");
  assert.equal(prompt(s, true), "Moor");
});

test("near a dock but failing the check, the prompt says why", () => {
  const cases = [
    [helm(0, 6), "Too high to moor"],
    [helm(0, -6), "Too low to moor"],
    [helm(home.r + 1, 0), "Closer to moor"],
    [helm(3 * home.r, 0), "Closer to moor"], // about three radii, inclusive
  ];
  for (const [state, text] of cases) {
    assert.equal(prompt(state, false), text);
    assert.equal(prompt(state, true), text);
  }
});

test("beyond three dock radii there is no prompt", () => {
  assert.equal(prompt(helm(3 * home.r + 0.5, 0), false), null);
  assert.equal(prompt(helm(20, 0, 9), true), null);
});

test("away from the helm there is no prompt, moored or not", () => {
  const near = helm(0, 0);
  near.piloting = false;
  assert.equal(prompt(near, false), null);
  assert.equal(moor(near), true);
  assert.equal(prompt(near, true), null);
});

test("with no dock to measure there is no prompt", () => {
  const s = helm(0, 0);
  s.ship.pos.x = Number.NaN;
  assert.equal(prompt(s, false), null);
});

test("the touch button reads Cast off when moored and Moor when the check is ok", () => {
  const moored = helm(0, 0);
  moor(moored);
  assert.equal(words.mooringButton(moored, mooringCheck(moored)), "Cast off");
  const ready = helm(1, 0, 1);
  assert.equal(words.mooringButton(ready, mooringCheck(ready)), "Moor");
});

test("the touch button hides when the check fails or the pilot is off the helm", () => {
  for (const state of [helm(0, 0, 3.5), helm(0, 6), helm(home.r + 1, 0), helm(50, 0)]) {
    assert.equal(words.mooringButton(state, mooringCheck(state)), null);
  }
  const deck = helm(0, 0);
  moor(deck);
  deck.piloting = false;
  assert.equal(words.mooringButton(deck, mooringCheck(deck)), null);
});

test("too fast, the prompt names the brake: S on keys, the stick pulled back on touch", () => {
  // At the helm, S and the touch stick pulled down both give thrust -1.
  const s = helm(0, 0, 3.5);
  assert.equal(prompt(s, false), "Too fast to moor · S brakes");
  assert.equal(prompt(s, true), "Too fast to moor · pull back to brake");
});
