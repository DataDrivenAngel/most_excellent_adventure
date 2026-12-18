// Free debris: pieces that broke off a hull. Headless and deterministic, like
// sim.js. A body is plain data, { id, type, x, y, z, vx, vy, vz, age, resting },
// so a snapshot of ship.debris is a JSON copy. `age` counts integrated ticks.
//
// Each tick, semi-implicit Euler at the fixed step dt:
//   vy' = max(-DEBRIS_TERMINAL, vy - DEBRIS_GRAVITY * dt)
//   p'  = p + v' * dt
// Horizontal velocity is never changed in flight, so a body keeps the hull
// velocity it inherited. Before the terminal clamp the result after n ticks is
//   y_n = y_0 + n * vy_0 * dt - DEBRIS_GRAVITY * dt^2 * n * (n + 1) / 2
//   x_n = x_0 + n * vx_0 * dt
//
// Contact is deliberately simple: a body meets island terrain only. It lands on
// an island top it crosses from above and rests there. It cannot enter the rock
// from the side or from below; it loses its horizontal speed (and any climb) and
// drops down the cliff instead. A body created inside the rock (a piece shed
// while the hull is pressed into a cliff) is held there horizontally and falls
// out through the underside; it never rests inside or on top. Contact is tested
// at the end of each tick, so a body could skip a sliver of rock thinner than
// one tick of horizontal travel.
//
// Non-goals, on purpose: debris does not collide with the ship, the player or
// other debris, and it never causes damage. That keeps the cost at O(cap) per
// tick with no pairwise tests, rules out chain reactions of breaking parts, and
// keeps the authoritative state small enough to snapshot.
import { ceilingAt, groundAt } from "./terrain.js";

// Downward acceleration (m/s^2): the player's fast-fall gravity in sim.js step()
// (the player uses 16 until falling faster than 5 m/s; debris uses 22 throughout).
export const DEBRIS_GRAVITY = 22;
// Fastest fall (m/s): the player's terminal speed in sim.js step().
export const DEBRIS_TERMINAL = 24;
// Most bodies alive at once; the oldest is evicted first.
export const DEBRIS_CAP = 32;
// Ticks a body lives, resting or not: 20 s at the sim's 60 Hz step.
export const DEBRIS_LIFETIME = 1200;
// World height (m) below which a body is removed, 10 m under the lowest island tip.
export const DEBRIS_KILL_Y = -40;

// Add a body launched from pos with vel (any objects with finite x, y, z). A
// body with a non-finite component is not created, so it can never poison the
// terrain lookups. Returns the new body, or null.
export function spawnDebris(ship, type, pos, vel) {
  const values = [pos.x, pos.y, pos.z, vel.x, vel.y, vel.z];
  if (!values.every(Number.isFinite)) return null;
  const [x, y, z, vx, vy, vz] = values;
  repairDebrisId(ship);
  const body = { id: ship.debrisNextId, type, x, y, z, vx, vy, vz, age: 0, resting: false };
  ship.debrisNextId += 1;
  ship.debris.push(body);
  // Ids only grow and removal keeps order, so the front is always the oldest.
  if (ship.debris.length > DEBRIS_CAP) ship.debris.splice(0, ship.debris.length - DEBRIS_CAP);
  return body;
}

// The one id counter rule, applied where an id is allocated and on refit: a
// counter that is not a safe non-negative integer (missing from a restored
// state, say) resumes one past the largest live id, or 0 with no bodies.
export function repairDebrisId(ship) {
  const next = ship.debrisNextId;
  if (Number.isSafeInteger(next) && next >= 0) return;
  let resume = 0;
  for (const { id } of ship.debris) if (Number.isSafeInteger(id) && id >= resume) resume = id + 1;
  ship.debrisNextId = resume;
}

// Advance every body one tick of dt seconds and drop expired ones, in order.
export function stepDebris(ship, dt) {
  const { debris } = ship;
  let kept = 0;
  for (const body of debris) {
    body.age += 1;
    if (body.age >= DEBRIS_LIFETIME) continue;
    if (!body.resting) {
      fall(body, dt);
      if (body.y < DEBRIS_KILL_Y) continue;
    }
    debris[kept++] = body;
  }
  debris.length = kept;
}

function fall(body, dt) {
  const { x: x0, y: y0, z: z0 } = body;
  body.vy = Math.max(-DEBRIS_TERMINAL, body.vy - DEBRIS_GRAVITY * dt);
  body.x += body.vx * dt;
  body.y += body.vy * dt;
  body.z += body.vz * dt;
  const ground = groundAt(body.x, body.z);
  if (ground === null || body.y >= ground) return; // open sky or above the top
  if (y0 >= (groundAt(x0, z0) ?? ground)) {
    // Crossed the top from above: settle on it.
    body.y = ground;
    body.vx = body.vy = body.vz = 0;
    body.resting = true;
    return;
  }
  const ceiling = ceilingAt(body.x, body.z);
  if (ceiling === null || body.y <= ceiling) return; // passing beneath the island
  // Would end inside the rock from the side or below: stay outside it.
  body.x = x0;
  body.z = z0;
  body.vx = body.vz = 0;
  if (body.vy > 0) {
    body.y = y0;
    body.vy = 0;
  }
}
