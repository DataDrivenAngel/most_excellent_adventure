import * as T from "../vendor/three.module.min.js";
import { Model } from "./shapes.js";

function island(m, x, y, z, r, random) {
  const rock = [0x85665b, 0x60515b, 0x926855, 0x564560];
  m.rock(rock[0], [x, y - r * 0.64, z], [r, r * 0.85, r]);
  m.rock(0xa1c935, [x, y - r * 0.04, z], [r * 1.06, r * 0.24, r * 1.06]);
  for (let i = 0; i < 11; i++) {
    const a = (i * 2 * Math.PI) / 11;
    const px = x + Math.cos(a) * r * 0.73,
      pz = z + Math.sin(a) * r * 0.73;
    const h = r * (0.5 + random() * 0.76);
    m.rod(rock[i % 4], [px, y - h, pz], [px, y, pz], r * 0.17, r * 0.35, 5);
    m.rock(i % 2 ? 0x83b432 : 0xaad139, [px, y, pz], [0.36 * r, 0.15 * r, 0.36 * r]);
    if (random() > 0.35) {
      const top = y + r * (0.44 + random() * 0.42);
      m.rod(0x5c3733, [px, y, pz], [px, top, pz], r * 0.034);
      m.rod(0x126754, [px, y + r * 0.26, pz], [px, top, pz], r * 0.19, 0, 7);
      m.rod(0x318944, [px, y + r * 0.4, pz], [px, top + r * 0.21, pz], r * 0.15, 0, 7);
    }
  }
  for (let i = 0; i < 6; i++) {
    const s = r * (0.05 + random() * 0.15);
    m.rock(
      rock[i % 4],
      [x + r * (random() - 0.5) * 2.7, y - r * (1 + random() * 1.4), z],
      [s, s * 1.55, s],
    );
  }
}

export function sky(scene, scenery) {
  let seed = 85;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const dome = new T.Mesh(
    new T.SphereGeometry(420, 48, 32),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 dir;
    void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 dir;
    void main(){
      vec3 n=normalize(dir);
      vec3 sky=mix(vec3(1.,.93,.76),vec3(.28,.797,.945),smoothstep(-.33,.08,n.y));
      sky=mix(sky,vec3(.05,.43,.85),smoothstep(.01,.39,n.y));
      sky=mix(sky,vec3(.32,.76,.91),smoothstep(.23,.81,-n.y));
      float s=distance(n,normalize(vec3(.80,.262,.505)));
      sky+=vec3(1.,.68,.35)*(.33*exp(-4.*s)+.6*exp(-16.*s)+.8*(1.-smoothstep(.062,.064,s)));
      gl_FragColor=vec4(sky,1.);
    }`,
    }),
  );
  scene.add(dome);
  scene.fog = new T.FogExp2(0xace5ff, 0.009);
  const lands = new Model();
  island(lands, -6, -7, -53, 5.6, random);
  island(lands, 43, -5, -19, 5, random);
  for (let i = 0; i < 21; i++) {
    const a = (2 * Math.PI * i) / 21,
      r = 78 + random() * 85;
    island(lands, r * Math.cos(a), -25 + random() * 21, r * Math.sin(a), 2 + random() * 6, random);
  }
  island(lands, 30, -3, 24, 5.4, random);
  const terrain = lands.mesh();
  terrain.castShadow = false;
  scenery.add(terrain);
  const clouds = new Model();
  for (let i = 0; i < 68; i++) {
    const a = random() * Math.PI * 2,
      r = 35 + random() * 150;
    const h = i % 6 === 0 ? 25 + random() * 16 : -29 - random() * 12;
    for (let j = 0; j < 7; j++) {
      const s = 2 + random() * 7;
      clouds.rock(
        0xfff9ee,
        [r * Math.cos(a), h + (s - 4) * 0.6, r * Math.sin(a) + j * 5],
        [s * 1.3, s * 0.83, s * 1.34],
        0,
      );
    }
  }
  const banks = clouds.mesh(
    new T.MeshLambertMaterial({
      color: 0xd3e7fe,
      emissive: 0x566d80,
      fog: false,
      flatShading: true,
    }),
  );
  banks.castShadow = false;
  scenery.add(banks);
  return dome;
}
