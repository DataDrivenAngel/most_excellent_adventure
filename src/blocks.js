import { pieces } from "./hull.js";
import { Model } from "./shapes.js";

function deck() {
  const m = new Model();
  m.box(0x663725, [0, -0.15, 0], [0.99, 0.16, 0.99]);
  for (let i = 0; i < 4; i++) {
    const z = (i - 1.5) * 0.25;
    m.box(i % 2 ? 0xd58b47 : 0xe8a455, [0, -0.04, z], [0.99, 0.08, 0.241]);
    for (const x of [-0.4, 0.4]) m.box(0x684135, [x, 0, z], [0.035, 0.008, 0.035]);
  }
  for (const z of [-0.49, 0.49]) m.box(0xeab153, [0, -0.1, z], [1, 0.04, 0.024]);
  return m.mesh();
}

// Reuse geometry between identical parts and remove stale raycast targets.
export function blocks(boat) {
  const models = { tile: deck() };
  const attached = new Map();
  return (parts, ghost) => {
    for (const [id, mesh] of attached) {
      if (id === "preview" ? ghost : parts[id]) continue;
      boat.remove(mesh);
      mesh.material.dispose();
      attached.delete(id);
    }
    const placements = pieces(parts);
    if (ghost) placements.push(["preview", ghost]);
    for (const [id, p] of placements) {
      let mesh = attached.get(id);
      const source = models[p.type];
      if (!mesh) {
        mesh = source.clone();
        mesh.material = source.material.clone();
        mesh.userData.part = id;
        boat.add(mesh);
        attached.set(id, mesh);
      }
      mesh.geometry = source.geometry;
      mesh.position.set(p.x, p.y, p.z);
      mesh.rotation.y = (-p.rotation * Math.PI) / 2;
      if (id === "preview") {
        mesh.material.transparent = true;
        mesh.material.opacity = 0.68;
        mesh.material.vertexColors = false;
        mesh.material.color.set(p.invalid ? 0xff5641 : 0x53ffd8);
        mesh.position.y += 0.025;
      } else mesh.material.color.setRGB(1, 0.4 + p.health * 0.006, 0.4 + p.health * 0.006);
    }
  };
}
