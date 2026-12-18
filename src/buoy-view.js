// Draws the navigation buoy from buoy.js: one group at BUOY with one mesh per
// part. Built once at load; nothing here reads or writes state.
import * as T from "../vendor/three.module.min.js";
import { BUOY, buoyParts } from "./buoy.js";

// Segments round each cylinder and sphere.
const RADIAL_SEGMENTS = 16;
// Rings from pole to pole on each sphere.
const SPHERE_RINGS = 10;

export function makeBuoyView() {
  const group = new T.Group();
  for (const part of buoyParts()) {
    const geometry =
      part.shape === "sphere"
        ? new T.SphereGeometry(part.radius, RADIAL_SEGMENTS, SPHERE_RINGS)
        : new T.CylinderGeometry(part.radius, part.radius, part.height, RADIAL_SEGMENTS);
    const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ color: part.color }));
    mesh.position.y = part.y;
    group.add(mesh);
  }
  group.position.set(BUOY.x, BUOY.y, BUOY.z);
  return group;
}
