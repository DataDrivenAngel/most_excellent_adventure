import assert from "node:assert/strict";
import test from "node:test";
import { cell, example, moduleOf } from "../src/hull.js";
import { createState, install, step, toggleHelm } from "../src/sim.js";
import { nearestDock } from "../src/terrain.js";

// Round 10 Step 2: if a custom hull's helm tile breaks away while piloting, the
// pilot falls back to the nearest dock rather than being stranded on a helmless
// deck. An intact helm is unaffected. Deterministic.

test("losing the helm tile falls the pilot back to a dock, not stranded", () => {
  const s = createState();
  install(s, example(false), true);
  toggleHelm(s);
  for (let i = 0; i < 20; i++) step(s, { thrust: 1 });

  const dock = nearestDock(s.ship.pos.x, s.ship.pos.z);
  s.ship.parts[cell(-2, 0)].health = 0; // the helm tile breaks
  step(s); // detachBroken removes it; the fallback fires

  assert.ok(!moduleOf(s.ship.parts, "helm")); // helm gone
  assert.equal(s.piloting, false); // no longer at a (vanished) helm
  assert.equal(s.player.pos.x, dock.x); // respawned at the dock
  assert.equal(s.player.pos.y, dock.y);
  assert.equal(s.player.pos.z, dock.z);
  assert.ok([s.player.vel.x, s.player.vel.y, s.player.vel.z].every(Number.isFinite));
  assert.equal(s.player.rope, null); // nothing left dangling
});

test("a hull with an intact helm keeps piloting normally", () => {
  const s = createState();
  install(s, example(false), true);
  toggleHelm(s);
  for (let i = 0; i < 40; i++) step(s, { thrust: 1 });
  assert.ok(moduleOf(s.ship.parts, "helm"));
  assert.equal(s.piloting, true);
});
