import assert from "node:assert/strict";
import test from "node:test";
import { createState, deckLocal, grabLedge, step } from "../src/sim.js";

// Round 7 Step 1: ledge climb. An airborne character beside a walkable deck
// edge can grab it and pull up onto the deck, like the ladder climb. Opt-in
// via grabLedge, so existing trials are unchanged. Deterministic.

test("a character at a reachable deck ledge climbs up onto the deck", () => {
  const s = createState();
  const p = s.player;
  // Just off the starboard edge of the starter deck, airborne, below deck level.
  p.grounded = false;
  p.pos.set(0, -0.6, 2.0);
  grabLedge(s);
  assert.ok(p.climb); // a ledge was in reach
  for (let i = 0; i < 80; i++) step(s);
  const feet = deckLocal(s.ship, p.pos);
  assert.equal(p.climb, null); // climb finished
  assert.ok(p.grounded); // standing again
  assert.ok(Math.abs(feet.y) < 0.05); // on the deck surface (y = 0)
  assert.ok(Math.abs(feet.z) <= 1.55); // pulled inboard onto the hull
});

test("ledge climb does not trigger with no ledge in reach", () => {
  const s = createState();
  const p = s.player;
  p.grounded = false;
  p.pos.set(60, 5, 60); // far from the ship and any island
  grabLedge(s);
  assert.ok(!p.climb); // nothing grabbed
  assert.equal(p.grounded, false); // and no spurious grounding
});

test("ledge climb does not trigger while already grounded on deck", () => {
  const s = createState();
  grabLedge(s); // player starts grounded on the deck
  assert.ok(!s.player.climb);
});
