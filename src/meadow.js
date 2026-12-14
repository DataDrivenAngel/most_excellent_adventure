import * as T from "../vendor/three.module.min.js";
import { Model } from "./shapes.js";
import { groundAt, islands } from "./terrain.js";

export function meadow(scene, random) {
  const grass = new Model(),
    shrubs = new Model();
  for (const { x, z, r } of islands) {
    for (let i = 0; i < r * r * 8; i++) {
      const px = x + (random() - 0.5) * r * 2.2,
        pz = z + (random() - 0.5) * r * 2.2;
      const y = groundAt(px, pz);
      if (y === null) continue;
      const patch = Math.sin(px * 1.7) + Math.cos(pz * 1.2);
      if (patch < -0.65) continue;
      const h = 0.12 + random() * 0.23 + patch * 0.04;
      const tint = patch > 0.65 ? 0xb2c94e : 0x70b357;
      for (let j = 0; j < 5; j++) {
        const a = j * 2.4;
        const dx = Math.cos(a),
          dz = Math.sin(a);
        const bx = px + dx * 0.09,
          bz = pz + dz * 0.09;
        grass.face(
          tint,
          [bx - dz * 0.04, y - 0.04, bz + dx * 0.04],
          [bx + dz * 0.04, y - 0.04, bz - dx * 0.04],
          [bx + dx * 0.14, y + h * random() + 0.07, bz + dz * 0.14],
        );
      }
      if (i % 21 === 0) {
        shrubs.rod(0x547e32, [px, y - 0.03, pz], [px, y + h, pz], 0.012, 0.009, 4);
        shrubs.rock(i % 2 ? 0xffbd43 : 0xffede2, [px, y + h, pz], [0.085, 0.075, 0.085]);
      }
      if (i % 49 === 0 && r > 5) {
        for (let j = 0; j < 3; j++)
          shrubs.rock(
            [0x276445, 0x40874d, 0x8db546][j],
            [px + j * 0.22, y + 0.16, pz],
            [0.45, 0.56 - j * 0.09, 0.4],
          );
      }
    }
  }
  const clock = { value: 0 };
  const material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.clock = clock;
    shader.vertexShader =
      "uniform float clock;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      if(gl_VertexID%3==2) transformed.x+=.08+.09*sin(clock*2.3+position.x*.85+position.z*.52);
    `,
      );
  };
  const blades = grass.mesh(material);
  blades.castShadow = false;
  scene.add(blades, shrubs.mesh());
  return (time) => {
    clock.value = time;
  };
}
