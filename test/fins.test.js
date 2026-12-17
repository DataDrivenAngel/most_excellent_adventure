import assert from "node:assert/strict";
import test from "node:test";
import { WIND } from "../src/aero.js";
import { cell, engines, example, piece } from "../src/hull.js";
import { speedMadeGood } from "../src/sail-trials.js";
import { createState, install, step, toggleHelm } from "../src/sim.js";

// Fin balance: each fin should matter, up to the damping cap. Fin spots are legal
// builder placements on the wide raft.
const FIN_SPOTS = [
  [-4, 1],
  [-4, -1],
  [-3, 1],
];

function raft(fins, { engineless = false } = {}) {
  const parts = example(true);
  if (engineless)
    for (const [id, p] of Object.entries(parts)) if (engines[p.type]) delete parts[id];
  for (const [x, z] of FIN_SPOTS.slice(0, fins)) parts[cell(x, z)] = piece("fin", x, z, 0, 0);
  return parts;
}

// Mean sideways speed (m/s) over 8 s of light thrust in a quartering breeze.
function drift(fins) {
  const s = createState();
  install(s, raft(fins), true);
  s.ship.wind.set(-4.2, 0, 4.2);
  toggleHelm(s);
  let side = 0;
  let n = 0;
  for (let t = 0; t < 600; t++) {
    step(s, { thrust: 0.4 });
    if (t < 120) continue;
    const c = Math.cos(s.ship.yaw);
    const sn = Math.sin(s.ship.yaw);
    side += Math.abs(s.ship.vel.x * sn + s.ship.vel.z * c);
    n++;
  }
  return side / n;
}

test("each fin cuts sideways drift, with little gained past the cap", () => {
  const [none, one, two, three] = [0, 1, 2, 3].map(drift);
  assert.ok(one < none, `one fin ${one} vs none ${none}`);
  assert.ok(two < one * 0.85, `two fins ${two} should clearly beat one ${one}`);
  assert.ok(three <= two, `three fins ${three} vs two ${two}`);
  assert.ok(two - three < (one - two) * 0.25, "a third fin adds only a little");
});

test("an engineless raft with one fin still makes headway toward an upwind buoy", () => {
  const s = createState();
  install(s, raft(1, { engineless: true }), true);
  s.ship.wind.set(WIND.x, 0, WIND.z);
  // WIND blows toward +x, so the buoy is upwind at -x. Hold a starboard-tack
  // course 40 degrees off the wind with the sail sheeted to the hull.
  const course = Math.PI - (40 * Math.PI) / 180; // aero.js angle; sim yaw is its negative
  s.ship.yaw = -course;
  toggleHelm(s);
  const buoy = { x: s.ship.pos.x - 500, z: s.ship.pos.z };
  let made = 0;
  let n = 0;
  for (let t = 0; t < 60 * 90; t++) {
    const error = Math.atan2(Math.sin(-s.ship.yaw - course), Math.cos(-s.ship.yaw - course));
    step(s, { steer: Math.max(-1, Math.min(1, -2 * error)) });
    if (t < 60 * 30) continue;
    const here = { x: s.ship.pos.x, z: s.ship.pos.z };
    made += speedMadeGood({ x: s.ship.vel.x, z: s.ship.vel.z }, here, buoy);
    n++;
  }
  assert.ok(made / n > 0.05, `speed made good upwind ${made / n} m/s`);
});
