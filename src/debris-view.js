// Draws ship.debris. A read-only consumer of sim state: one box per live body,
// keyed by id. The tumble is cosmetic and derived from id and age, never stored.
import * as T from "../vendor/three.module.min.js";

// Box size (m) of one debris piece, about a deck tile.
const SIZE = [0.9, 0.3, 0.9];
// Part colours from blocks.js; anything else reads as deck planking.
const TINT = { keel: 0x18465a, beam: 0x286070, crate: 0x8a5a2b };
const PLANK = 0xd58b47;

// Which bodies need a new mesh, which meshes move, and which ids to drop.
// `shown` maps a meshed id to the body type it was built for; a reused id with a
// new type is dropped and rebuilt.
export function reconcile(shown, bodies) {
  const add = [];
  const update = [];
  const remove = [];
  const live = new Set();
  for (const body of bodies) {
    live.add(body.id);
    const type = shown.get(body.id);
    if (type === body.type) update.push(body);
    else {
      if (type !== undefined) remove.push(body.id);
      add.push(body);
    }
  }
  for (const id of shown.keys()) if (!live.has(id)) remove.push(id);
  return { add, update, remove };
}

// A slow spin per axis (rad/s) that differs by id. A resting body lies flat and
// keeps only its id-based heading.
export function tumble(body) {
  const seed = body.id * 0.618034;
  const heading = (seed % 1) * Math.PI * 2;
  if (body.resting) return { x: 0, y: heading, z: 0 };
  const t = body.age / 60;
  return {
    x: t * (0.8 + ((seed * 3) % 1)),
    y: heading + t * (0.4 + ((seed * 5) % 1)),
    z: t * (0.6 + ((seed * 7) % 1)),
  };
}

export function makeDebrisView(scene) {
  const group = new T.Group();
  scene.add(group);
  const geometry = new T.BoxGeometry(...SIZE);
  const materials = new Map();
  const material = (type) => {
    const color = Object.hasOwn(TINT, type) ? TINT[type] : PLANK;
    if (!materials.has(color)) materials.set(color, new T.MeshStandardMaterial({ color }));
    return materials.get(color);
  };
  const meshes = new Map();
  const shown = new Map();
  const place = (mesh, body) => {
    const spin = tumble(body);
    // The body point is the bottom of the piece, so a resting box sits on the ground.
    mesh.position.set(body.x, body.y + SIZE[1] / 2, body.z);
    mesh.rotation.set(spin.x, spin.y, spin.z);
  };
  return {
    group,
    sync(debris) {
      const { add, update, remove } = reconcile(shown, debris);
      for (const id of remove) {
        group.remove(meshes.get(id));
        meshes.delete(id);
        shown.delete(id);
      }
      for (const body of add) {
        const mesh = new T.Mesh(geometry, material(body.type));
        mesh.castShadow = true;
        group.add(mesh);
        meshes.set(body.id, mesh);
        shown.set(body.id, body.type);
        place(mesh, body);
      }
      for (const body of update) place(meshes.get(body.id), body);
    },
  };
}
