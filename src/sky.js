import * as T from "../vendor/three.module.min.js";
import { meadow } from "./meadow.js";
import { Model, weather } from "./shapes.js";

import { islands } from "./terrain.js";

function island(m, x, y, z, r, random) {
  const rock = [0x85665b, 0x60515b, 0x926855, 0x564560];
  m.rock(rock[0], [x, y - r * 0.64, z], [r, r * 0.85, r]);
  m.rock(0x2fa0aa, [x, y - r * 0.04, z], [r * 1.06, r * 0.24, r * 1.06]);
  for (let i = 0; i < 11; i++) {
    const a = (i * 2 * Math.PI) / 11;
    const px = x + Math.cos(a) * r * 0.73,
      pz = z + Math.sin(a) * r * 0.73;
    const h = r * (0.5 + random() * 0.76);
    m.rod(rock[i % 4], [px, y - h, pz], [px, y, pz], r * 0.17, r * 0.35, 5);
    m.rock(i % 2 ? 0x287c81 : 0x46a8a9, [px, y, pz], [0.36 * r, 0.15 * r, 0.36 * r]);
    if (random() > 0.35) {
      const top = y + r * (0.44 + random() * 0.42);
      m.rod(0x5c3733, [px, y, pz], [px, top, pz], r * 0.034);
      m.rod(0x126754, [px, y + r * 0.26, pz], [px, top, pz], r * 0.19, 0, 7);
      m.rod(0x65989e, [px, y + r * 0.4, pz], [px, top + r * 0.21, pz], r * 0.15, 0, 7);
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

export function sky(scene, scenery, land) {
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
      uniforms: { clock: { value: 0 } },
      fragmentShader: `varying vec3 dir;
    uniform float clock;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 p){
      vec2 i=floor(p), f=fract(p);
      f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                 mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
    }
    void main(){
      vec3 n=normalize(dir);
      vec3 haze=vec3(.88,.93,.95);
      vec3 sky=mix(haze,vec3(.16,.52,.84),smoothstep(-.06,.64,n.y));
      vec2 uv=n.xz/max(.08,abs(n.y));
      uv.x+=clock*.027;
      float cloud=.55*noise(uv)+.29*noise(uv*2.2)+.16*noise(uv*5.1);
      float cover=smoothstep(n.y<0.?.24:.49,.72,cloud)*smoothstep(.04,.25,abs(n.y));
      sky=mix(sky,vec3(1.,.99,.95),cover);
      float d=distance(n,normalize(vec3(12.,7.,8.)));
      sky+=vec3(.84,.62,.32)*(exp(-7.*d)+.5*(1.-smoothstep(.054,.058,d)));
      gl_FragColor=vec4(sky,1.);
    }`,
    }),
  );
  scene.add(dome);
  scene.fog = new T.FogExp2(0xe0edf2, 0.012);
  const lands = new Model();

  for (let i = 0; i < 21; i++) {
    const a = (2 * Math.PI * i) / 21,
      r = 78 + random() * 85;
    island(lands, r * Math.cos(a), -25 + random() * 21, r * Math.sin(a), 2 + random() * 6, random);
  }
  const platforms = new Model();
  for (const { x, y, z, r, wedges, rim } of islands) {
    for (const faces of wedges) {
      for (const [a, b, c] of faces) {
        const tint = [0x81b462, 0x94bf69, 0x6ca956, 0x7ab661][Math.floor(random() * 4)];
        platforms.face(tint, a.toArray(), b.toArray(), c.toArray());
      }
    }
    const base = rim.map((v) => [
      x + (v.x - x) * 0.84,
      y - r * (0.43 + random() * 0.28),
      z + (v.z - z) * 0.84,
    ]);
    rim.forEach((v, i) => {
      const k = (i + 1) % rim.length;
      const a = v.toArray(),
        b = rim[k].toArray();
      const lip = a.slice(),
        next = b.slice();
      lip[1] -= 0.46;
      next[1] -= 0.46;
      platforms.face(0x557e40, a, b, next, lip);
      platforms.face([0x79555d, 0x85665b, 0x674f64][i % 3], lip, next, base[k], base[i]);
      platforms.face(0x51405a, base[i], base[k], [x, y - r * 1.24, z]);
      if (r < 5 || i % 4 === 0) return;
      const tree = wedges[i][random() > 0.5 ? 7 : 9][0];
      const h = 1.6 + random() * 3.2;
      const top = tree.clone();
      top.y += h;
      platforms.rod(0x674036, tree.toArray(), top.toArray(), 0.16, 0.09, 6);
      for (let j = 0; j < 3; j++) {
        const low = tree.clone(),
          high = tree.clone();
        low.y += h * (0.24 + j * 0.24);
        high.y += h * (0.89 + j * 0.21);
        platforms.rod(
          [0x155956, 0x237868, 0x48a489][j],
          low.toArray(),
          high.toArray(),
          h * (0.31 - j * 0.055),
          0,
          7,
        );
      }
    });
  }
  land.add(weather(platforms.mesh()));
  const terrain = lands.mesh();
  terrain.castShadow = false;
  scenery.add(terrain);
  const banks = [-32, 19, 46].map((height, layer) => {
    const clouds = new Model();
    for (let i = 0; i < 32; i++) {
      const a = random() * Math.PI * 2;
      const r = (layer ? 64 : 22) + random() * 86;
      const h = height + random() * 11;
      for (let j = 0; j < 6; j++) {
        const size = 3 + random() * 8;
        clouds.rock(
          0xffffff,
          [r * Math.cos(a) + j * 4, h + size * 0.32, r * Math.sin(a)],
          [size * 1.45, size * (layer === 2 ? 0.26 : 0.69), size],
        );
      }
    }
    const bank = clouds.mesh(
      new T.MeshLambertMaterial({ color: 0xd6e5ee, emissive: 0x879cb6, flatShading: true }),
    );
    bank.castShadow = bank.receiveShadow = false;
    scenery.add(bank);
    return bank;
  });
  const sway = meadow(scene, random);
  return (eye, time) => {
    sway(time);
    dome.position.copy(eye);
    dome.material.uniforms.clock.value = time;
    banks.forEach((bank, i) => {
      bank.position.x = 18 * Math.sin(time * (0.025 + i * 0.012) + i);
    });
  };
}
