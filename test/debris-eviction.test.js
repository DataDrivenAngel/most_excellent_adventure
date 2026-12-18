import assert from "node:assert/strict";
import test from "node:test";
import { DEBRIS_CAP, DEBRIS_LIFETIME } from "../src/debris.js";
import { example, piece, pieces } from "../src/hull.js";
import { createState, install, step } from "../src/sim.js";
import { groundAt, islands } from "../src/terrain.js";
import { assertPlainState } from "./.helpers/plain-data.js";

// Debris past its cap, made the way the game makes it: the wide hull hovers
// over an island, and every 40 ticks a wave of its parts break at once and are
// put back. Every body lands and rests, so the third and fourth waves overflow
// the cap of 32. Waves of 12 make 48 bodies and overflow by 4 then 12; waves of
// 11 make 44 and overflow by 1 then 11, so an eviction that removes one body
// too many shows as a short count. The state is checked to be plain data on
// every tick, so bodies falling, landing and at rest are all walked. Fixed
// inputs only.

const WAVES = 4;
const GAP = 40;

const breakable = (parts) =>
  pieces(parts)
    .filter(([id, p]) => id !== "hull" && p.type !== "helm" && p.type !== "sail")
    .map(([id]) => id)
    .sort();

function overflow(wave) {
  const s = createState();
  install(s, example(true), true);
  const land = islands[3];
  s.ship.pos.set(land.x, groundAt(land.x, land.z) + 4, land.z);
  const ticks = [];
  for (let tick = 1; tick <= WAVES * GAP; tick++) {
    const refill = [];
    if (tick % GAP === 1) {
      for (const id of breakable(s.ship.parts).slice(0, wave)) {
        const p = s.ship.parts[id];
        refill.push([id, piece(p.type, p.x, p.z, p.y, p.rotation)]);
        p.health = 0;
      }
    }
    const before = s.ship.debris.map((d) => ({ ...d }));
    const next = s.ship.debrisNextId;
    step(s);
    assertPlainState(s, `tick ${tick}`);
    for (const [id, p] of refill) s.ship.parts[id] = p;
    ticks.push({
      tick,
      before,
      next,
      after: s.ship.debris.map((d) => ({ ...d })),
      nextAfter: s.ship.debrisNextId,
    });
  }
  return ticks;
}

for (const wave of [12, 11]) {
  test(`waves of ${wave}: past the cap the oldest are evicted, the newest kept, no id returns`, () => {
    const gone = new Set();
    const evicted = [];
    let landed = 0;
    for (const { tick, before, next, after, nextAfter } of overflow(wave)) {
      const ids = after.map((d) => d.id);
      const falling = new Set(before.filter((d) => !d.resting).map((d) => d.id));
      landed += after.filter((d) => d.resting && falling.has(d.id)).length;
      // No body expires or falls away in this run, so every tick keeps exactly
      // the newest min(cap, live + made) ids.
      const count = Math.min(DEBRIS_CAP, before.length + nextAfter - next);
      assert.equal(ids.length, count, `tick ${tick}: live count`);
      assert.deepEqual(
        ids,
        Array.from({ length: count }, (_, i) => nextAfter - count + i),
        `tick ${tick}: live ids`,
      );
      for (const id of ids) assert.ok(!gone.has(id), `tick ${tick}: id ${id} returned`);
      for (let id = next; id < nextAfter; id++)
        assert.ok(ids.includes(id), `tick ${tick}: new body ${id} was dropped`);
      const left = before.filter((d) => !ids.includes(d.id));
      for (const d of left) {
        // Resting and younger than the lifetime: only eviction removes such a body.
        assert.ok(d.resting && d.age + 1 < DEBRIS_LIFETIME, `fixture: tick ${tick} body ${d.id}`);
        assert.ok(
          ids.every((id) => id > d.id),
          `tick ${tick}: evicted ${d.id} while an older body stayed`,
        );
        gone.add(d.id);
        evicted.push(d.id);
      }
    }
    const made = WAVES * wave;
    assert.equal(landed, made, "fixture: every body went from falling to resting under the walker");
    assert.deepEqual(
      evicted,
      Array.from({ length: made - DEBRIS_CAP }, (_, i) => i),
    );
  });
}

// Bursts of 33 (odd) and 34 (even) parts: an eviction that removes one body
// too many leaves 31 after the odd one.
const BURSTS = [33, 34, 33];

test("across refits that each overflow the cap in one tick, ids stay unique and run on", () => {
  // A renderer keyed by id must never see one id name two bodies.
  const s = createState();
  const land = islands[3];
  s.ship.pos.set(land.x, groundAt(land.x, land.z) + 4, land.z);
  const seen = new Set();
  let made = 0;
  for (const [refit, burst] of BURSTS.entries()) {
    install(s, example(true), refit === 0);
    assert.deepEqual(s.ship.debris, [], "a refit clears the bodies");
    assert.equal(s.ship.debrisNextId, made, "and keeps the counter");
    const ids = breakable(s.ship.parts);
    assert.ok(ids.length >= burst, `fixture: ${ids.length} parts can break at once`);
    for (const id of ids.slice(0, burst)) s.ship.parts[id].health = 0;
    step(s);
    made += burst;
    const live = s.ship.debris.map((d) => d.id);
    assert.equal(live.length, DEBRIS_CAP, `refit ${refit}: live count after ${burst} at once`);
    const kept = Array.from({ length: DEBRIS_CAP }, (_, i) => made - DEBRIS_CAP + i);
    assert.deepEqual(live, kept, `refit ${refit}: the oldest of the burst made room`);
    for (const id of live) assert.ok(!seen.has(id), `refit ${refit}: id ${id} seen before`);
    for (const id of live) seen.add(id);
  }
  assert.equal(seen.size, BURSTS.length * DEBRIS_CAP);
});
