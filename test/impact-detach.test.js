import assert from "node:assert/strict";
import test from "node:test";
import { example } from "../src/hull.js";
import { createState, install, moor, step, toggleHelm, unmoor } from "../src/sim.js";

// N3: an island strike can break the struck part, which then detaches on the
// same tick while ship.impact still names it for about 1.5 s. Everything the
// HUD shows about the strike must be readable without that part.
function strike() {
  const s = createState();
  const b = s.ship;
  install(s, example(false), true);
  toggleHelm(s);
  b.pos.set(1, -1, 0);
  b.altitude = -1;
  b.yaw = -Math.PI / 2; // bow toward the practice island, as in hull.test.js
  // The run starts in the home dock's berth and drives out past the dock: cast
  // off as the game does, so only the cliff strikes the hull.
  assert.ok(moor(s));
  unmoor(s);
  for (const p of Object.values(b.parts)) if (p.type === "tile") p.health = 1; // engines keep full thrust
  let tick = 0;
  while (!b.impact) {
    step(s, { thrust: 1 });
    assert.ok(++tick < 300, "the bow reaches the cliff");
  }
  return s;
}

test("an impact that breaks its part stays readable as plain data until it expires", () => {
  const s = strike();
  const b = s.ship;
  const struck = b.impact.part;
  assert.equal(Object.hasOwn(b.parts, struck), false, "the struck part broke away");
  assert.equal(b.debris.at(-1).type, b.impact.type);
  let ticks = 0;
  while (b.impact) {
    assert.equal(b.impact.part, struck);
    assert.equal(typeof b.impact.type, "string");
    assert.equal(b.impact.health, 0);
    assert.deepEqual(JSON.parse(JSON.stringify(b.impact)), b.impact);
    step(s, { thrust: -1 });
    ticks++;
    assert.ok(ticks < 120, "the impact expires");
  }
  assert.ok(ticks > 60, "the impact is not cleared early");
});

test("an impact on a part that survives records its type and health after the strike", () => {
  const s = createState();
  const b = s.ship;
  install(s, example(false), true);
  toggleHelm(s);
  b.pos.set(1, -1, 0);
  b.altitude = -1;
  b.yaw = -Math.PI / 2;
  assert.ok(moor(s)); // cast off from the home berth, as above
  unmoor(s);
  for (let i = 0; i < 150 && !b.impact; i++) step(s, { thrust: 1 });
  const part = b.parts[b.impact.part];
  assert.equal(b.impact.type, part.type);
  assert.equal(b.impact.health, part.health);
  assert.ok(part.health > 0 && part.health < 100);
});

test("the same strike gives the same impact on every run", () => {
  assert.deepEqual(strike().ship.impact, strike().ship.impact);
});
