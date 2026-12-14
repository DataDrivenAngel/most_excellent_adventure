import { Box3, Euler, Quaternion, Triangle, Vector3 } from "../vendor/three.core.min.js";
import { catalog, custom, directions, engines, pieces } from "./hull.js";
import { islands } from "./terrain.js";

// Overlapping spheres approximate the rigid structure. Cloth and ropes can flex.
const shapes = [];
function ball(part, x, y, z, r) {
  shapes.push({ part, local: new Vector3(x, y, z), r });
}
for (const side of [-1, 1]) {
  for (let x = -4; x <= 3; x++) ball("hull", x, -0.86, side * 0.69, 1.02);
  for (let x = -5; x <= -2.5; x += 0.5)
    ball(side < 0 ? "port" : "starboard", x, -0.8, side * 2.46, 0.56);
}
ball("hull", 4, -0.6, 0, 1.12);
ball("hull", 4.95, -0.15, 0, 0.72);
for (let i = 0; i < 4; i++) ball("hull", 5.3 + i * 0.36, 0.32 + i * 0.18, 0, 0.25);
for (let y = 0; y <= 7.25; y += 0.5) ball("mast", 0, y, 0, 0.3);

const solids = islands.map(({ wedges, cliffs }) => {
  const bounds = new Box3();
  const faces = [];
  for (const points of [...wedges.flat(), ...cliffs.flat()]) {
    for (let i = 2; i < points.length; i++) {
      const triangle = new Triangle(points[0], points[i - 1], points[i]);
      const box = new Box3().setFromPoints([triangle.a, triangle.b, triangle.c]);
      bounds.union(box);
      faces.push({ triangle, box });
    }
  }
  return { bounds, faces };
});

export function collide(ship, onlyPart) {
  const blocks = pieces(ship.parts);
  const reach = blocks.reduce(
    (r, [, p]) =>
      Math.max(r, Math.hypot(p.x, p.y, p.z) + (p.type === "sail" ? 6 : p.type === "ramp" ? 2 : 1)),
    8,
  );
  const nearby = solids.filter((s) => s.bounds.distanceToPoint(ship.pos) < reach);
  if (!nearby.length) return null;
  const rotation = new Quaternion().setFromEuler(new Euler(ship.bank, ship.yaw, 0, "YXZ"));
  const center = new Vector3(),
    nearest = new Vector3(),
    normal = new Vector3();
  const colliders = custom(ship.parts) ? [] : shapes.slice();
  for (const [part, p] of blocks) {
    const add = (x, y, z, r) =>
      colliders.push({ part, local: new Vector3(p.x + x, p.y + y, p.z + z), r });
    if (engines[p.type]) {
      for (const x of [-0.35, 0, 0.35]) add(x, -0.32, 0, 0.41);
      continue;
    }
    if (p.type === "sail") {
      for (let i = 1; i <= 10; i++) add(0, i * 0.48, 0, 0.29);
      for (let i = -3; i <= 3; i++) add(0, 3.6, i * 0.58, 0.32);
    }
    if (p.type === "helm") add(0.3, 0.7, 0, 0.46);
    if (catalog[p.type].access) {
      const [dx, dz] = directions[p.rotation];
      for (let i = 0; i < 8; i++) {
        const t = (i + 0.5) / 8;
        const x = p.type === "ladder" ? 0.32 : 0.5 - t * catalog[p.type].run;
        for (const z of [-0.27, 0.27]) add(x * dx - z * dz, -2 * t, x * dz + z * dx, 0.3);
      }
      continue;
    }
    if (p.type === "hatch") {
      for (const [dx, dz] of directions)
        for (let t = -0.4; t <= 0.4; t += 0.2)
          add(dx * 0.45 - dz * t, -0.06, dz * 0.45 + dx * t, 0.12);
      continue;
    }
    if (p.type === "pillar") {
      for (let h = -0.85; h < 0.8; h += 0.25) add(0, h, 0, 0.17);
      continue;
    }
    if (p.type === "riser") for (let i = 1; i <= 4; i++) add(0, -i * 0.4, 0, 0.45);
    if (p.type === "keel") add(0, -0.38, 0, 0.42);
    if (p.type === "panel") {
      const angle = (p.rotation * Math.PI) / 2;
      for (const t of [-0.3, 0, 0.3])
        add(t * Math.cos(angle), -0.48 - t, t * Math.sin(angle), 0.42);
      continue;
    }
    for (const dx of [-0.25, 0.25])
      for (const dz of [-0.25, 0.25])
        colliders.push({ part, local: new Vector3(p.x + dx, p.y - 0.13, p.z + dz), r: 0.35 });
  }
  let impact = null;
  // At 60 Hz the fastest tip travels less than the smallest radius per step.
  // Correct the deepest overlap first, then check again at the corrected pose.
  for (let pass = 0; pass < 5; pass++) {
    let depth = 0,
      part;
    for (const shape of colliders) {
      if (onlyPart && shape.part !== onlyPart) continue;
      if (ship.parts[shape.part].type === "empty") continue;
      center.copy(shape.local).applyQuaternion(rotation).add(ship.pos);
      for (const solid of nearby) {
        if (solid.bounds.distanceToPoint(center) >= shape.r) continue;
        for (const { triangle, box } of solid.faces) {
          if (box.distanceToPoint(center) >= shape.r) continue;
          triangle.closestPointToPoint(center, nearest);
          const distance = nearest.distanceTo(center);
          if (shape.r - distance <= depth) continue;
          depth = shape.r - distance;
          normal.subVectors(center, nearest).normalize();
          if (!distance) triangle.getNormal(normal);
          part = shape.part;
        }
      }
    }
    if (!depth) break;
    ship.pos.addScaledVector(normal, depth + 0.0001);
    const speed = Math.max(0, -normal.dot(ship.vel));
    ship.vel.addScaledVector(normal, speed);
    if (!impact || speed > impact.speed) impact = { part, speed };
    // Avoid winding up the hover spring while pushing against a surface.
    if (normal.y > 0.55) ship.altitude = Math.max(ship.altitude, ship.pos.y - 0.5);
    if (normal.y < -0.55) ship.altitude = Math.min(ship.altitude, ship.pos.y + 0.5);
  }
  return impact;
}
