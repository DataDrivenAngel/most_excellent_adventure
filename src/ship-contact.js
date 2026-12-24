import { hullReach, liveColliders } from "./contact.js";
import { deckWorld, strike, velocityAt } from "./sim.js";

// Insert swept hull bounds into every overlapping cell. Generate a pair only
// once, even if several cells are shared.
function* cells({ ship, old }) {
  const r = hullReach(ship.parts);
  const span = (a, b) => [
    Math.floor((Math.min(a, b) - r) / 32),
    Math.floor((Math.max(a, b) + r) / 32),
  ];
  const [x0, x1] = span(ship.pos.x, old.pos.x),
    [z0, z1] = span(ship.pos.z, old.pos.z);
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) yield `${x},${z}`;
}

function* pairs(frames) {
  const bins = new Map();
  for (const frame of frames) {
    const nearby = new Set();
    for (const key of cells(frame)) {
      if (!bins.has(key)) bins.set(key, []);
      const bin = bins.get(key);
      for (const other of bin) nearby.add(other);
      bin.push(frame);
    }
    for (const other of nearby) yield [other, frame];
  }
}

function spheres({ ship, old }) {
  return liveColliders(ship).map(({ local, part, r }) => ({
    part,
    r,
    from: deckWorld(old, local),
    to: deckWorld(ship, local),
  }));
}

// Sweep each pair of spheres to closest approach. Use the deepest overlap
// for a single impulse and one damage event per contact episode.
// Use the remaining overlap for separating bodies. For a sweep through
// the contact plane, stop the normal component at first contact.
export function contactCorrection(start, end, radius) {
  const delta = end.clone().sub(start);
  const travel = delta.lengthSq();
  const approach = -start.dot(delta);
  const t = Math.max(0, Math.min(1, approach / (travel || 1)));
  const closest = start.clone().addScaledVector(delta, t);
  if (closest.lengthSq() >= radius * radius) return null;
  if (t === 0 || t === 1) {
    const depth = radius - end.length();
    return depth > 0 ? { depth, normal: end.normalize() } : null;
  }
  const disc = approach ** 2 - travel * (start.lengthSq() - radius ** 2);
  const entry = Math.max(0, (approach - Math.sqrt(Math.max(0, disc))) / travel);
  const normal = start.addScaledVector(delta, entry).normalize();
  return { normal, depth: radius - end.dot(normal) };
}

function impact(a, b) {
  const right = spheres(b);
  let hit = null;
  for (const x of spheres(a))
    for (const y of right) {
      const end = y.to.clone().sub(x.to);
      const start = y.from.clone().sub(x.from);
      const correction = contactCorrection(start, end, x.r + y.r);
      if (!correction || correction.depth <= (hit?.depth ?? 0)) continue;
      const { normal, depth } = correction;
      if (!normal.lengthSq()) normal.copy(a.ship.vel).sub(b.ship.vel);
      if (!normal.lengthSq()) normal.set(1, 0, 0);
      hit = { x, y, depth, normal: normal.normalize() };
    }
  return hit;
}

function resolve(a, b, hit, fresh) {
  const { x, y, normal, depth } = hit;
  const speed = velocityAt(a.ship, x.to).sub(velocityAt(b.ship, y.to)).dot(normal);
  const count = Number(!a.ship.moored) + Number(!b.ship.moored);
  if (!count) return;
  for (const [frame, part, sign] of [
    [a, x.part, -1],
    [b, y.part, 1],
  ]) {
    if (fresh && speed > 3) strike(frame, { part, speed });
    if (frame.ship.moored) continue;
    frame.ship.pos.addScaledVector(normal, (sign * depth) / count);
    if (speed > 0) frame.ship.vel.addScaledVector(normal, (sign * speed) / count);
  }
}

export function shipContacts(frames, previous) {
  const current = new Set();
  for (const [a, b] of pairs(frames)) {
    const key = `${a.ship.id}:${b.ship.id}`;
    const reach = hullReach(a.ship.parts) + hullReach(b.ship.parts);
    const travel = a.ship.pos.distanceTo(a.old.pos) + b.ship.pos.distanceTo(b.old.pos);
    if (a.ship.pos.distanceTo(b.ship.pos) > reach + travel) continue;
    const hit = impact(a, b);
    if (!hit) continue;
    current.add(key);
    resolve(a, b, hit, !previous.has(key));
  }
  return current;
}
