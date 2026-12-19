import assert from "node:assert/strict";
import { moor, step, unmoor } from "../src/sim.js";

// Cast-off assertions shared by every kind of berth, so a dock and a shore are
// held to the same rules by the same code. A site is
// { berthed(parts?), arriving(), trialOnCastOff }: berthed returns a state
// moored there with the pilot at the helm in the game wind (with `parts`
// installed first when given), arriving returns one under way at the helm,
// slow and in reach, with a trial running. trialOnCastOff is whether leaving
// starts a trial.

const json = (s) => JSON.stringify(s);

export function throttleCastsOff(site) {
  for (const thrust of [1, -1, 0.3]) {
    const s = site.berthed();
    const berth = s.ship.pos.clone();
    step(s, { thrust });
    assert.equal(s.ship.moored, null, `thrust ${thrust} stayed moored`);
    assert.equal(s.ship.trialRunning, site.trialOnCastOff);
    for (let i = 0; i < 180; i++) step(s, { thrust });
    assert.ok(s.ship.pos.distanceTo(berth) > 1, `thrust ${thrust} did not move the ship`);
  }
}

export function throttleMatchesKey(site) {
  const byThrottle = site.berthed();
  const byKey = site.berthed();
  unmoor(byKey);
  for (let i = 0; i < 90; i++) {
    step(byThrottle, { thrust: 1, steer: 0.4 });
    step(byKey, { thrust: 1, steer: 0.4 });
  }
  assert.equal(json(byThrottle), json(byKey));
}

export function steerStaysMoored(site) {
  for (const command of [
    { steer: 1 },
    { steer: -1 },
    { thrust: 0.05 },
    { thrust: -0.05 },
    { lift: 0.05 },
    { lift: -0.04, thrust: 0.03, steer: 1 },
    {},
  ]) {
    const s = site.berthed();
    const berth = s.ship.pos.clone();
    for (let i = 0; i < 300; i++) step(s, command);
    assert.notEqual(s.ship.moored, null, `${JSON.stringify(command)} cast off`);
    assert.ok(s.ship.pos.distanceTo(berth) < 1e-9);
  }
}

export function heldMoorSticks(site) {
  for (const command of [{ thrust: 1 }, { lift: 1 }, { thrust: 1, lift: 1 }]) {
    const s = site.arriving();
    assert.equal(moor(s), true);
    for (let i = 0; i < 300; i++) step(s, command);
    assert.notEqual(s.ship.moored, null, `${JSON.stringify(command)} cast off while held`);
    assert.equal(s.ship.castOffArmed, false);
    step(s, {});
    assert.notEqual(s.ship.moored, null);
    step(s, command);
    assert.equal(s.ship.moored, null, `${JSON.stringify(command)} did not cast off`);
    assert.equal(s.ship.trialRunning, site.trialOnCastOff);
  }
}

// Each way a custom hull can lose its helm while berthed: the tile gone, or
// health that is not a positive number. Nobody is left to command the ship.
export function helmlessStays(site, parts) {
  const losses = [
    (ship, id) => delete ship.parts[id],
    ...[0, -1, Number.NaN, "5"].map((health) => (ship, id) => {
      ship.parts[id].health = health;
    }),
    (ship, id) => delete ship.parts[id].health,
  ];
  for (const [n, lose] of losses.entries()) {
    for (const command of [{ thrust: 1 }, { lift: 1 }, { thrust: -1, lift: -1 }]) {
      const label = `loss ${n} ${JSON.stringify(command)}`;
      const s = site.berthed(parts());
      step(s, {});
      assert.equal(s.ship.castOffArmed, true, label);
      const helm = Object.keys(s.ship.parts).find((id) => s.ship.parts[id].type === "helm");
      lose(s.ship, helm);
      const berth = s.ship.pos.clone();
      step(s, command);
      assert.notEqual(s.ship.moored, null, `${label} cast off`);
      assert.equal(s.ship.trialRunning, false, label);
      for (let i = 0; i < 120; i++) step(s, command);
      assert.ok(s.ship.pos.toArray().every(Number.isFinite), `${label} position not finite`);
      assert.ok(s.ship.pos.distanceTo(berth) < 1e-9, `${label} left its berth`);
    }
  }
}

// Writes a JSON snapshot back into a live state of the same shape: vectors take
// their numbers, everything else is copied, so the state really went through
// JSON and the sim can step it.
export function restoreInto(live, plain) {
  for (const [key, value] of Object.entries(plain)) {
    const target = live[key];
    if (target?.isVector3) target.set(value.x, value.y, value.z);
    else if (
      target &&
      typeof target === "object" &&
      value &&
      typeof value === "object" &&
      !Array.isArray(value)
    )
      restoreInto(target, value);
    else live[key] = value;
  }
  for (const key of Object.keys(live)) if (!(key in plain)) delete live[key];
  return live;
}
