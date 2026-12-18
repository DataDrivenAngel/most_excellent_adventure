import assert from "node:assert/strict";
import test from "node:test";
import { DEBRIS_CAP, DEBRIS_LIFETIME } from "../src/debris.js";
import { example, piece, pieces } from "../src/hull.js";
import { createState, install, step } from "../src/sim.js";
import { groundAt, islands } from "../src/terrain.js";

// Debris past its cap, made the way the game makes it: the wide hull hovers
// over an island, and every 40 ticks twelve of its parts break at once and are
// put back. Every body lands and rests, so the third and fourth waves overflow
// the cap of 32: 48 bodies are made and the 16 oldest make room. Fixed inputs only.

const WAVES = 4;
const WAVE = 12;
const GAP = 40;

const breakable = (parts) =>
  pieces(parts)
    .filter(([id, p]) => id !== "hull" && p.type !== "helm" && p.type !== "sail")
    .map(([id]) => id)
    .sort();

function overflow() {
  const s = createState();
  install(s, example(true), true);
  const land = islands[3];
  s.ship.pos.set(land.x, groundAt(land.x, land.z) + 4, land.z);
  const ticks = [];
  for (let tick = 1; tick <= WAVES * GAP; tick++) {
    const refill = [];
    if (tick % GAP === 1) {
      for (const id of breakable(s.ship.parts).slice(0, WAVE)) {
        const p = s.ship.parts[id];
        refill.push([id, piece(p.type, p.x, p.z, p.y, p.rotation)]);
        p.health = 0;
      }
    }
    const before = s.ship.debris.map((d) => ({ ...d }));
    const next = s.ship.debrisNextId;
    step(s);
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

test("past the cap the oldest bodies are evicted, the newest kept, and no id returns", () => {
  const gone = new Set();
  const evicted = [];
  for (const { tick, before, next, after, nextAfter } of overflow()) {
    const ids = after.map((d) => d.id);
    assert.ok(ids.length <= DEBRIS_CAP, `tick ${tick}: ${ids.length} bodies`);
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
  const made = WAVES * WAVE;
  assert.deepEqual(
    evicted,
    Array.from({ length: made - DEBRIS_CAP }, (_, i) => i),
  );
});

test("across refits that each overflow the cap in one tick, ids stay unique and run on", () => {
  // A renderer keyed by id must never see one id name two bodies.
  const s = createState();
  const land = islands[3];
  s.ship.pos.set(land.x, groundAt(land.x, land.z) + 4, land.z);
  const seen = new Set();
  let made = 0;
  for (let refit = 0; refit < 3; refit++) {
    install(s, example(true), refit === 0);
    assert.deepEqual(s.ship.debris, [], "a refit clears the bodies");
    assert.equal(s.ship.debrisNextId, made, "and keeps the counter");
    const ids = breakable(s.ship.parts);
    assert.ok(ids.length > DEBRIS_CAP, `fixture: ${ids.length} parts break at once`);
    for (const id of ids) s.ship.parts[id].health = 0;
    step(s);
    made += ids.length;
    const live = s.ship.debris.map((d) => d.id);
    const kept = Array.from({ length: DEBRIS_CAP }, (_, i) => made - DEBRIS_CAP + i);
    assert.deepEqual(live, kept, `refit ${refit}: the oldest of the burst made room`);
    for (const id of live) assert.ok(!seen.has(id), `refit ${refit}: id ${id} seen before`);
    for (const id of live) seen.add(id);
  }
  assert.equal(seen.size, 3 * DEBRIS_CAP);
});
