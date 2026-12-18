import assert from "node:assert/strict";
import test from "node:test";
import { buildColliders } from "../src/contact.js";
import { dockPost } from "../src/mooring-layout.js";
import { createState, moor, mooringCheck } from "../src/sim.js";
import { docks, groundAt, islands, nearestDock } from "../src/terrain.js";

// Pins moor() to the rule it had before mooringCheck existed, as changed by the
// dock contact fix: a too-fast moor no longer deals damage (dock damage comes
// from contact in step), so every refused moor changes nothing. oldMoor is that
// function with the speed limit raised to 3 m/s (limits 3 m/s and 4 m), the
// berth naming its kind and the post top it ties to, plus the founder's
// lastDock record, so any change in what moor() decides or writes at a dock
// shows up as a state difference.
function oldMoor(state) {
  const { ship } = state;
  const dock = nearestDock(ship.pos.x, ship.pos.z);
  if (!dock) return false;
  const reach = Math.hypot(ship.pos.x - dock.x, ship.pos.z - dock.z);
  if (reach > dock.r || Math.abs(ship.pos.y - dock.y) > 4) return false;
  if (ship.vel.length() > 3) return false;
  ship.dockingSpeed = ship.vel.length();
  ship.trialRunning = false;
  const post = dockPost(docks.indexOf(dock));
  const anchor = { x: post.x, y: post.y + post.height, z: post.z };
  ship.moored = { x: ship.pos.x, y: ship.pos.y, z: ship.pos.z, kind: "dock", anchor };
  ship.castOffArmed = false;
  ship.vel.setScalar(0);
  ship.turn = 0;
  ship.dockContact = { dock: docks.indexOf(dock), clear: 0, struck: 0, berthed: true };
  ship.lastDock = docks.indexOf(dock);
  return true;
}

// The shore rule, from the island table alone and by brute force rather than
// the sim's projection and crossing count. Each rim is the island's cliff-top
// corners joined in order. The origin is over a top when the rim winds round
// it (angle sum). The tie point keeps a quarter of a rim edge off each corner
// (the wedge seams); of points sampled every RIM_STEP m there, the one nearest
// the origin is the island's, 1 m inland is its anchor, and the hull's gap is
// from it to the nearest collider sphere placed by the ship's pose. A shore is
// in reach at a gap of at most 6 m; of several, the smallest gap wins; the
// height limit is 4 m from the ground at the anchor. Every sample within
// RIM_STEP of the nearest could be the true nearest point; where they fall on
// both sides of a limit, or name two shores, sampling cannot decide: "unsure".
const RIM_STEP = 0.02;
const EPS = 1e-6;
const rimSamples = islands.map((land) => {
  const corners = land.cliffs.map((faces) => faces[0][0]);
  const tie = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / RIM_STEP);
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const p = { x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) };
      if (t >= 0.25 && t <= 0.75) tie.push(p);
    }
  }
  return { land, corners, tie };
});

function winding(corners, x, z) {
  let sum = 0;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    const [ax, az, bx, bz] = [a.x - x, a.z - z, b.x - x, b.z - z];
    sum += Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
  }
  return Math.abs(sum) > Math.PI;
}

function rimDistance(corners, x, z) {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(a.x + t * dx - x, a.z + t * dz - z));
  }
  return best;
}

// Per origin: whether it is over a top or too near a rim to say, and each
// island's tie points within RIM_STEP of its nearest.
const rimCache = new Map();
function rimsAround(x, z) {
  const key = `${x},${z}`;
  if (!rimCache.has(key)) {
    const d = (p) => Math.hypot(p.x - x, p.z - z);
    const nearRim = rimSamples.some((r) => rimDistance(r.corners, x, z) < EPS);
    const over = rimSamples.some((r) => winding(r.corners, x, z));
    const near = rimSamples.map((r) => {
      const best = Math.min(...r.tie.map(d));
      return r.tie.filter((p) => d(p) <= best + RIM_STEP);
    });
    rimCache.set(key, { nearRim, over, near });
  }
  return rimCache.get(key);
}

function shoreRule(ship) {
  const { x, y, z } = ship.pos;
  const dock = nearestDock(x, z);
  if (dock && Math.hypot(x - dock.x, z - dock.z) <= dock.r) return { moors: false };
  const { nearRim, over, near } = rimsAround(x, z);
  if (nearRim) return { unsure: "on a rim" };
  if (over) return { moors: false, over: true };
  const [c, s] = [Math.cos(ship.yaw), Math.sin(ship.yaw)];
  const spheres = buildColliders(ship).map(({ local, r }) => ({
    x: x + local.x * c + local.z * s,
    z: z - local.x * s + local.z * c,
    r,
  }));
  const gap = (p) => Math.min(...spheres.map((q) => Math.hypot(q.x - p.x, q.z - p.z) - q.r));
  const ranges = near.map((points) => {
    const gaps = points.map(gap);
    return { lo: Math.min(...gaps) - EPS, hi: Math.max(...gaps) + EPS, points };
  });
  if (ranges.some((g) => g.lo <= 6 && g.hi > 6)) return { unsure: "reach" };
  const inReach = ranges.filter((g) => g.hi <= 6);
  if (inReach.length === 0) return { moors: false };
  const best = inReach.reduce((m, g) => (g.lo < m.lo ? g : m));
  if (inReach.some((g) => g !== best && g.lo <= best.hi)) return { unsure: "two shores" };
  const { land } = rimSamples[ranges.indexOf(best)];
  const anchors = best.points.map((p) => {
    const inward = Math.hypot(land.x - p.x, land.z - p.z);
    const ax = p.x + (land.x - p.x) / inward;
    const az = p.z + (land.z - p.z) / inward;
    return { x: ax, y: groundAt(ax, az), z: az };
  });
  if (anchors.some((a) => a.y === null)) return { unsure: "no ground" };
  const rises = anchors.map((a) => Math.abs(y - a.y));
  const tall = rises[0] > 4;
  if (rises.some((r) => r > 4 !== tall)) return { unsure: "height" };
  return { moors: !tall && ship.vel.length() <= 3, anchors };
}

// Outside every berth, a shore in reach moors under the same height and speed
// limits: the same held pose, but no docking speed and no dock episode. The
// anchor written is the check's, which must lie on the rule's chosen shore.
function shoreMoor(state, check, anchors) {
  const { ship } = state;
  if (anchors) {
    assert.ok(check.ok && check.kind === "shore", `the rule moors, the check says ${check.reason}`);
    const off = Math.min(
      ...anchors.map((a) => Math.hypot(a.x - check.anchor.x, a.z - check.anchor.z)),
    );
    assert.ok(off <= RIM_STEP + 1e-9, `anchor ${off} m off the rule's shore`);
  }
  if (!check.ok || check.kind !== "shore") return false;
  ship.trialRunning = false;
  ship.moored = {
    x: ship.pos.x,
    y: ship.pos.y,
    z: ship.pos.z,
    kind: "shore",
    anchor: check.anchor,
  };
  ship.castOffArmed = false;
  ship.vel.setScalar(0);
  ship.turn = 0;
  return true;
}

function placed(x, y, z, speed, startMoored) {
  const s = createState();
  s.ship.pos.set(x, y, z);
  s.ship.vel.set(speed * 0.8, speed * 0.36, -speed * 0.48); // |vel| = speed
  s.ship.turn = 0.3;
  s.ship.trialRunning = true;
  if (startMoored) s.ship.moored = { x: 0, y: 0, z: 0 };
  return s;
}

test("moor() decides and berths exactly as the original rule, and a refusal writes nothing", () => {
  const offsets = [-6, -4.01, -4, -2.83, 0, 2.83, 3.99, 4, 6];
  const heights = [-5, -4.01, -4, -1, 0, 3.99, 4, 4.01, 9];
  const speeds = [0, 1.5, 3, 3.01, 4, 9];
  // Each island's rim on one bearing, so the sweep also runs over tops and
  // just off the shores.
  const rims = islands.map((land) => {
    const a = Math.PI / 32;
    let r = 0;
    while (groundAt(land.x + (r + 0.05) * Math.cos(a), land.z + (r + 0.05) * Math.sin(a)) !== null)
      r += 0.05;
    return [land.x + r * Math.cos(a), land.z + r * Math.sin(a)];
  });
  const origins = [...docks.map((d) => [d.x, d.z]), [15.5, 4.5], [200, -80], ...rims];
  let cases = 0;
  let berthed = 0;
  let fast = 0;
  let shores = 0;
  let overs = 0;
  const unsure = {};
  for (const [ox, oz] of origins)
    for (const dx of offsets)
      for (const dz of offsets)
        for (const y of heights)
          for (const speed of speeds)
            for (const startMoored of [false, true]) {
              const actual = placed(ox + dx, y, oz + dz, speed, startMoored);
              const expected = placed(ox + dx, y, oz + dz, speed, startMoored);
              const { reason } = mooringCheck(actual);
              // moor() decides on the berth alone, moored or not (as oldMoor).
              const berth = mooringCheck(placed(ox + dx, y, oz + dz, speed, false));
              const rule = shoreRule(expected.ship);
              // Where sampling cannot decide, the check's own kind is taken.
              const shore = rule.unsure ? berth.kind === "shore" : rule.moors;
              if (rule.unsure) unsure[rule.unsure] = (unsure[rule.unsure] ?? 0) + 1;
              if (rule.over) overs++;
              const label = JSON.stringify({ x: ox + dx, y, z: oz + dz, speed, startMoored });
              const result = moor(actual);
              assert.equal(
                result,
                shore ? shoreMoor(expected, berth, rule.anchors) : oldMoor(expected),
                label,
              );
              assert.equal(JSON.stringify(actual), JSON.stringify(expected));
              cases++;
              if (result) berthed++;
              if (result && shore) shores++;
              if (!result)
                assert.equal(
                  JSON.stringify(actual),
                  JSON.stringify(placed(ox + dx, y, oz + dz, speed, startMoored)),
                );
              if (reason === "fast") fast++;
            }
  // The sweep must exercise every branch, or agreement would prove little, and
  // the rule must decide nearly every case itself.
  assert.ok(
    cases > 10000 && berthed > 100 && fast > 50 && shores > 100 && overs > 1000,
    `${cases}/${berthed}/${fast}/${shores}/${overs}`,
  );
  const undecided = Object.values(unsure).reduce((a, b) => a + b, 0);
  assert.ok(undecided < cases * 0.05, `${JSON.stringify(unsure)} of ${cases} unsure`);
});
