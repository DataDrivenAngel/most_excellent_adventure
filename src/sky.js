import * as T from "../vendor/three.module.min.js";
import { Model } from "./shapes.js";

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
      fragmentShader: `varying vec3 dir;
    void main(){
      vec3 n=normalize(dir);
      vec3 sky=mix(vec3(.50,.24,.52),vec3(.12,.115,.32),smoothstep(-.13,.21,n.y));
      sky=mix(sky,vec3(.018,.027,.105),smoothstep(.14,.66,n.y));
      sky=mix(sky,vec3(.055,.04,.17),smoothstep(.1,.6,-n.y));
      vec3 moon=normalize(vec3(.80,.224,.535));
      float d=distance(n,moon);
      float shade=distance(n,normalize(moon+vec3(-.026,.035,.042)));
      float crescent=(1.-smoothstep(.077,.079,d))*smoothstep(.071,.073,shade);
      sky+=vec3(.38,.27,.19)*exp(-10.*d);
      sky=mix(sky,vec3(1.,.93,.69),crescent);
      gl_FragColor=vec4(sky,1.);
    }`,
    }),
  );
  scene.add(dome);
  scene.fog = new T.FogExp2(0x593880, 0.009);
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
        const tint = [0x54bc98, 0x59c49c, 0x4bb393, 0x50b895][Math.floor(random() * 4)];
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
      platforms.face(0x258880, a, b, next, lip);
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
  land.add(platforms.mesh());
  const terrain = lands.mesh();
  terrain.castShadow = false;
  scenery.add(terrain);
  const clouds = new Model();
  for (let i = 0; i < 68; i++) {
    const a = random() * Math.PI * 2,
      r = 35 + random() * 150;
    const h = i % 6 === 0 ? 48 + random() * 24 : -29 - random() * 12;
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
      color: 0x786799,
      emissive: 0x22193f,
      fog: false,
      flatShading: true,
    }),
  );
  banks.castShadow = false;
  scenery.add(banks);
  // Keep the stars on the sky sphere so they never drift when walking or flying.
  const stars = [];
  for (let i = 0; i < 1800; i++) {
    const a = random() * Math.PI * 2,
      y = random() * 1.35 - 0.35;
    const r = Math.sqrt(1 - y * y);
    if (r * Math.cos(a) * 0.81 + y * 0.227 + r * Math.sin(a) * 0.541 > 0.994) continue;
    stars.push(r * Math.cos(a) * 350, y * 350, r * Math.sin(a) * 350);
  }
  const field = new T.BufferGeometry();
  field.setAttribute("position", new T.Float32BufferAttribute(stars, 3));
  const glints = new T.Points(
    field,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { time: { value: 0 } },
      vertexShader: `uniform float time;
      varying float glow;
      void main(){
        float seed=fract(position.y*19.13);
        glow=.68+.32*sin(time*1.6+position.x);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=(seed>.92 ? 19.:2.+seed*3.)*(.6+.5*glow);
      }`,
      fragmentShader: `varying float glow;
      void main(){
        vec2 p=abs(gl_PointCoord*2.-1.);
        float star=1.-smoothstep(.75,1.,p.x+p.y+10.*p.x*p.y);
        gl_FragColor=vec4(1.,.9,.65,glow*(star+.24*exp(-4.*length(p))));
      }`,
    }),
  );
  dome.add(glints);
  return (eye, time) => {
    dome.position.copy(eye);
    glints.material.uniforms.time.value = time;
  };
}
