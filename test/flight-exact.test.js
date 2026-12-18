import assert from "node:assert/strict";
import test from "node:test";
import { example } from "../src/hull.js";
import { createState, install, moor, step, toggleHelm, unmoor } from "../src/sim.js";

// The other golden tests compare with tolerances. These pin a ship that never
// founders to the exact bits, so a change that only reorders floating point
// arithmetic (a + b + c versus a + (b + c)) fails here. The literals are the
// values 0679e52 produced for the same script.
const input = (t) => ({
  thrust: t % 300 < 200 ? 1 : -1,
  steer: Math.sin(t / 40) * 0.8,
  lift: t % 120 < 60 ? 0.7 : -0.6,
});

// [tick, ship.pos.y, ship.vel.y]
const EXPECTED = {
  starter: [
    [1, 0.00006877737685442326, 0.004126642611265396],
    [60, 1.3329937425014442, 2.872971186818943],
    [240, 2.1980667154477844, 0.9409560299025899],
    [600, 3.9659763505755343, -1.4573878153270021],
  ],
  custom: [
    [1, 0.000052336095715633216, 0.003140165742937993],
    [60, 1.0071762239546265, 2.1563059719081905],
    [240, 1.3738052667070109, -0.9503623761505329],
    [600, 2.316427614271244, -1.677018807985765],
  ],
};

for (const [name, rows] of Object.entries(EXPECTED)) {
  test(`${name}: a scripted flight matches its recorded values exactly`, () => {
    const s = createState();
    if (name === "custom") install(s, example(true), true);
    moor(s);
    unmoor(s);
    toggleHelm(s);
    const want = new Map(rows.map(([tick, y, vy]) => [tick, [y, vy]]));
    for (let t = 1; t <= 600; t++) {
      step(s, input(t));
      if (!want.has(t)) continue;
      const [y, vy] = want.get(t);
      assert.ok(!s.ship.foundered, `tick ${t}: foundered`);
      assert.ok(Object.is(s.ship.pos.y, y), `tick ${t}: pos.y ${s.ship.pos.y}, want ${y}`);
      assert.ok(Object.is(s.ship.vel.y, vy), `tick ${t}: vel.y ${s.ship.vel.y}, want ${vy}`);
    }
  });
}
