import * as T from "../vendor/three.module.min.js";

export const v = (x, y, z) => new T.Vector3(x, y, z);
const paint = new T.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
  side: T.DoubleSide,
  roughness: 0.92,
});
const up = v(0, 1, 0);

// Bake the faces of a static model into one draw call, including its colors.
export class Model {
  vertices = [];
  colors = [];

  add(geometry, color, pos, rotation) {
    if (rotation)
      geometry.applyQuaternion(
        rotation.isQuaternion
          ? rotation
          : new T.Quaternion().setFromEuler(new T.Euler(...rotation)),
      );
    geometry.translate(...pos);
    const p = geometry.attributes.position;
    const tint = new T.Color(color);
    for (let i = 0; i < (geometry.index?.count ?? p.count); i++) {
      const j = geometry.index ? geometry.index.getX(i) : i;
      this.vertices.push(p.getX(j), p.getY(j), p.getZ(j));
      this.colors.push(tint.r, tint.g, tint.b);
    }
  }
  box(color, pos, size, rotation) {
    this.add(new T.BoxGeometry(...size), color, pos, rotation);
  }
  rock(color, pos, size, detail = 0) {
    this.add(new T.DodecahedronGeometry(1, detail).scale(...size), color, pos);
  }
  rod(color, a, b, r, top = r, sides = 8) {
    const dir = v(...b).sub(v(...a));
    const mid = v(...a).lerp(v(...b), 0.5);
    this.add(
      new T.CylinderGeometry(top, r, dir.length(), sides),
      color,
      mid.toArray(),
      new T.Quaternion().setFromUnitVectors(up, dir.normalize()),
    );
  }
  face(color, ...points) {
    const c = new T.Color(color);
    for (let i = 2; i < points.length; i++) {
      this.vertices.push(...points[0], ...points[i - 1], ...points[i]);
      for (let j = 0; j < 3; j++) this.colors.push(c.r, c.g, c.b);
    }
  }
  mesh(material = paint) {
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(this.vertices, 3));
    geo.setAttribute("color", new T.Float32BufferAttribute(this.colors, 3));
    geo.computeVertexNormals();
    const mesh = new T.Mesh(geo, material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

// Bake local texture coordinates so grain and scuffs travel with the model.
export function weather(mesh, wood = false) {
  const n = 128;
  const pixels = new Uint8Array(n * n * 4);
  let seed = 17;
  for (let i = 0; i < n * n; i++) {
    seed = (seed * 16807) % 2147483647;
    const noise = seed / 2147483647;
    const x = ((i % n) * Math.PI * 2) / n,
      y = (Math.floor(i / n) * Math.PI * 2) / n;
    const streak = Math.sin(y * 14 + 2 * Math.sin(x * 2) + Math.sin(y * 4 + x));
    const stain = Math.sin(x * 3 + Math.cos(y * 4)) * Math.sin(y * 2 + x);
    const value = Math.min(
      255,
      219 + stain * 29 + streak * (wood ? 19 : 6) + noise * 36 - (noise < 0.032 ? 72 : 0),
    );
    pixels.set([value, value, value, 255], i * 4);
  }
  const map = new T.DataTexture(pixels, n, n);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  const p = mesh.geometry.attributes.position;
  const uv = [];
  for (let i = 0; i < p.count; i++) {
    uv.push(p.getX(i) * 0.43 + p.getY(i) * 0.17, p.getZ(i) * (wood ? 1.6 : 0.48) + p.getY(i) * 0.7);
  }
  mesh.geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  mesh.material = paint.clone();
  mesh.material.map = map;
  return mesh;
}
