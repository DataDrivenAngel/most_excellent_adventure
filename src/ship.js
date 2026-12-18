import * as T from "../vendor/three.module.min.js";
import { blocks, fade } from "./blocks.js";
import { healthOf } from "./hull.js";
import { engines, mounts } from "./parts.js";
import { Model, weather } from "./shapes.js";
import { hooks } from "./sim.js";

const timber = 0x753923,
  dark = 0x402732,
  brass = 0xffad37,
  ivory = 0xffefc7,
  red = 0xe63622,
  blue = 0x12506a;

function hull(m) {
  // Stations along the keel, each giving half-beam and sheer.
  const ribs = [
    [-5, 1.2, 0.28],
    [-4, 1.6, 0],
    [-2, 1.7, 0],
    [2, 1.7, 0],
    [4, 1.34, 0],
    [5.55, 0, 0.55],
  ];
  const layers = [
    [0, 1, brass],
    [-0.14, 1, timber],
    [-0.45, 0.96, blue],
    [-0.97, 0.87, brass],
    [-1.06, 0.88, 0x9d502a],
    [-1.36, 0.76, timber],
    [-1.67, 0.55, dark],
    [-1.88, 0.3],
  ];
  function at(i, j, s) {
    const [x, w, h] = ribs[i];
    const [y, scale] = layers[j];
    return [x * (0.67 + 0.33 * scale), y + h, s * w * scale];
  }
  for (let i = 1; i < ribs.length; i++) {
    m.face(
      i % 2 ? 0xc47a40 : 0xe59950,
      at(i - 1, 0, 1),
      at(i, 0, 1),
      at(i, 0, -1),
      at(i - 1, 0, -1),
    );
    for (let j = 1; j < layers.length; j++) {
      for (const s of [-1, 1]) {
        m.face(
          layers[j - 1][2],
          at(i - 1, j - 1, s),
          at(i, j - 1, s),
          at(i, j, s),
          at(i - 1, j, s),
        );
      }
      if (i === 1)
        m.face(layers[j - 1][2], at(0, j - 1, 1), at(0, j - 1, -1), at(0, j, -1), at(0, j, 1));
    }
  }
  for (let i = -3; i <= 3; i++) m.box(0x8e4724, [0, 0.012, i * 0.4], [8, 0.014, 0.018]);
  for (let i = -3; i <= 3; i++) {
    const x = i % 2 === 0 ? -1.48 : 0.63;
    m.box(0x83412b, [x, 0.012, i * 0.4 + 0.2], [0.02, 0.014, 0.39]);
    for (const d of [-1, 1])
      m.rod(
        dark,
        [x + d * 0.08, 0.006, i * 0.4 + 0.2],
        [x + d * 0.08, 0.015, i * 0.4 + 0.2],
        0.022,
      );
  }
  for (const s of [-1, 1]) {
    for (const x of [-2, -1, 0, 1, 2]) {
      m.rod(brass, [x, -0.69, 1.5 * s], [x, -0.69, 1.61 * s], 0.17);
      m.rod(0x152538, [x, -0.69, 1.61 * s], [x, -0.69, 1.63 * s], 0.115);
    }
    for (const x of [-3.9, -2.5, 2.5, 3.9]) {
      m.rod(timber, [x, 0, 1.35 * s], [x, 0.52, 1.35 * s], 0.065);
      m.rod(brass, [x, 0.5, 1.35 * s], [x, 0.57, 1.35 * s], 0.09);
    }
    for (const d of [-1, 1])
      m.rod(dark, [2.5 * d, 0.43, 1.35 * s], [3.9 * d, 0.43, 1.35 * s], 0.04);
    m.box(timber, [-3.4, -0.81, s * 1.93], [0.4, 0.32, 1.5]);
  }
}

// Separate meshes keep the sockets removable and the grapple targets in sync.
function enginePod(s, type) {
  const engine = engines[type];
  const m = new Model();
  const tube = (c, x, x2, r, r2 = r) =>
    m.rod(c, [x, -0.8, 2.46 * s], [x2, -0.8, 2.46 * s], r, r2, 12);
  tube(engine.color, -4.5, -2.45, 0.41, 0.52);
  tube(brass, -2.45, -1.85, 0.52, 0.14);
  for (const x of [-4.55, -4.26, -2.6]) tube(brass, x, x + 0.11, x < -3 ? 0.47 : 0.56);
  tube(dark, -5.18, -4.5, 0.15);
  tube(brass, -5.3, -5.1, 0.05, 0.23);

  if (type === "racing") {
    for (let i = 0; i < 5; i++) tube(dark, -3.5 + i * 0.14, -3.44 + i * 0.14, 0.57);
  }
  if (type === "light") tube(ivory, -3.65, -3.2, 0.49);
  return m.mesh();
}

function rig(m) {
  for (const hook of hooks) {
    m.rod(timber, [0, hook.y, 0], hook.toArray(), 0.09);
    m.rod(dark, [0, 7.2, 0], hook.toArray(), 0.034);
    m.rock(brass, hook.toArray(), [0.145, 0.145, 0.145]);
  }
  m.rod(timber, [0, 0, 0], [0, 7.4, 0], 0.15, 0.085);
  m.rod(brass, [0, 7.35, 0], [0, 7.55, 0], 0.145);
  m.rod(timber, [4.6, 0, 0], [6.45, 0.88, 0], 0.1, 0.055);
  for (const x of [-4.8, 6.45]) m.rod(dark, [0, 6.85, 0], [x, x < 0 ? 0.28 : 0.88, 0], 0.024);
  for (const s of [-1, 1]) m.rod(dark, [0, 6.85, 0], [1, 0, s * 1.6], 0.025);
  // Brass bindings and rope around the foot of the mast.
  for (const y of [0, 0.38, 2.1, 4.5]) {
    m.rod(brass, [0, y, 0], [0, y + 0.084, 0], 0.18, 0.18, 12);
  }
  for (let i = 0; i < 6; i++)
    m.rod(
      i % 2 ? 0xdca252 : 0xe5b660,
      [0, 0.1 + i * 0.045, 0],
      [0, 0.141 + i * 0.045, 0],
      0.165,
      0.165,
      12,
    );
  // Billowed panels. The alternating warm reds show the seams.
  const cloth = (u, t) => [
    0.06 - u * (3.95 - t * 2.15) + 0.47 * Math.sin(t * Math.PI),
    2.18 + t * 3.9 + u * 0.18,
    -0.16 - 1.08 * Math.sin(t * Math.PI) * Math.sin(0.35 + u * 2.35),
  ];
  for (let row = 0; row < 12; row++) {
    for (let col = 0; col < 8; col++) {
      const u = col / 8,
        t = row / 12;
      const c = row === 1 || row === 10 ? ivory : col % 2 ? 0xff4a22 : red;
      m.face(
        c,
        cloth(u, t),
        cloth(u + 1 / 8, t),
        cloth(u + 1 / 8, t + 1 / 12),
        cloth(u, t + 1 / 12),
      );
    }
  }
  for (const t of [0, 1]) m.rod(timber, cloth(-0.08, t), cloth(1.09, t), 0.07);
  // Four-point wind star appliqué follows the belly of the sail.
  const emblem = (x, y) => {
    const [px, py, pz] = cloth(0.51 + x, 0.48 + y);
    return [px, py, pz + 0.105];
  };
  for (let i = 0; i < 16; i++) {
    const point = (n) => {
      const a = (n * Math.PI) / 8;
      const r = n % 2 ? 0.085 : n % 4 ? 0.18 : 0.33;
      return emblem(r * Math.cos(a), 0.66 * r * Math.sin(a));
    };
    m.face(ivory, emblem(0, 0), point(i), point(i + 1));
  }
  for (let i = 0; i < 8; i++) {
    const point = (j) => [0.42 + j * 0.66, 2.24 - 0.1 * j, -0.32 * Math.sin((j * Math.PI) / 8)];
    m.face(i === 6 ? red : ivory, [0.35, 6.15, 0], point(i), point(i + 1));
  }
}

function makeWheel() {
  const m = new Model();
  const point = (a, r) => [0, Math.sin(a) * r, Math.cos(a) * r];
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12;
    m.rod(i % 3 === 0 ? brass : timber, point(a, 0.364), point(a + Math.PI / 12, 0.364), 0.044);
    if (i % 3) continue;
    m.rod(0x883721, [0, 0, 0], point(a, 0.47), 0.028, 0.022);
    m.rod(brass, point(a, 0.27), point(a, 0.315), 0.034);
    m.rod(dark, point(a, 0.414), point(a, 0.53), 0.03, 0.042);
    m.rod(i === 6 ? red : brass, point(a, 0.525), point(a, 0.55), 0.042);
  }
  m.rod(brass, [0.11, 0, 0], [-0.06, 0, 0], 0.108, 0.108, 12);
  m.rod(blue, [-0.06, 0, 0], [-0.077, 0, 0], 0.087, 0.087, 12);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const tip = (t, r) => [-0.08, r * Math.sin(t), r * Math.cos(t)];
    m.face(ivory, tip(a, 0.08), tip(a - 0.8, 0.026), tip(a + Math.PI, 0), tip(a + 0.8, 0.026));
  }
  const wheel = m.mesh();
  wheel.position.set(-2.25, 0.95, 0.96);
  return wheel;
}

// A lookout on the port rail.
function lookout() {
  const m = new Model();
  for (const s of [-1, 1]) {
    m.box(brass, [0, 0.035, s * 0.083], [0.18, 0.065, 0.09]);
  }
  m.rock(ivory, [0.075, 0.236, 0], [0.33, 0.22, 0.197]);
  m.rock(0xfffcf5, [-0.09, 0.474, 0], [0.2, 0.205, 0.194]);
  for (const s of [-1, 1]) {
    m.rock(0x8393aa, [0.16, 0.25, s * 0.15], [0.257, 0.14, 0.072]);
    m.rock(0xffffff, [-0.23, 0.52, s * 0.1], [0.088, 0.1, 0.085]);
    m.rock(0x1d2333, [-0.3, 0.51, s * 0.101], [0.04, 0.051, 0.039]);
  }
  m.rod(0xf34c2a, [-0.09, 0.31, 0], [-0.09, 0.389, 0], 0.194, 0.19);
  m.rod(brass, [-0.25, 0.413, 0], [-0.435, 0.395, 0], 0.086, 0.03, 5);
  // A bent wizard hat with a brass band and a bell on the tip.
  const felt = 0x643bb9;
  m.rod(felt, [-0.06, 0.6, 0], [-0.06, 0.64, 0], 0.311, 0.27, 12);
  m.rod(felt, [-0.06, 0.61, 0], [0.018, 0.88, -0.04], 0.193, 0.113);
  m.rod(brass, [-0.06, 0.631, 0], [-0.06, 0.7, 0], 0.221, 0.21, 10);
  m.rod(felt, [0, 0.84, -0.04], [0.12, 1.02, -0.105], 0.13, 0.063);
  m.rod(felt, [0.1, 1.015, -0.1], [0.21, 0.945, -0.16], 0.069, 0.022);
  m.rock(brass, [0.21, 0.914, -0.16], [0.049, 0.061, 0.049]);
  const bird = m.mesh();
  bird.position.set(-1.44, 0.95, -1.18);
  return bird;
}

function lantern() {
  const frame = new Model();
  frame.rod(dark, [0, 0, 0], [0, -0.17, 0], 0.012);
  frame.rod(brass, [0, -0.24, 0], [0, -0.15, 0], 0.16, 0.042, 6);
  frame.rod(brass, [0, -0.52, 0], [0, -0.48, 0], 0.1, 0.145, 6);
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    const x = 0.126 * Math.sin(angle),
      z = 0.126 * Math.cos(angle);
    frame.rod(dark, [x, -0.48, z], [x, -0.24, z], 0.012);
  }
  const lamp = frame.mesh();
  const glass = new T.Mesh(
    new T.CylinderGeometry(0.123, 0.123, 0.24, 6),
    new T.MeshBasicMaterial({ color: 0xffeb90 }),
  );
  glass.position.y = -0.36;
  const light = new T.PointLight(0xffb05a, 5.3, 6);
  light.position.set(-0.23, -0.36, 0.1);
  lamp.add(glass, light);
  lamp.position.set(-1.86, 2.27, -0.16);
  return lamp;
}

export function makeShip() {
  const m = new Model();
  hull(m);
  m.box(timber, [-2.12, 0.5, 0.96], [0.24, 1, 0.22]);
  rig(m);
  const post = (from, to, r, color) =>
    m.rod(color, [-1.44, from, -1.18], [-1.44, to, -1.18], r, r, 10);
  post(0, 0.95, 0.317, timber);
  for (const h of [0.07, 0.74, 0.884]) post(h, h + 0.066, 0.332, dark);
  const boat = new T.Group();
  const core = weather(m.mesh(), true);
  boat.add(core);
  const gull = lookout();
  const lamp = lantern();
  boat.add(gull, lamp);
  const wheel = makeWheel();
  boat.add(wheel);
  const prop = new Model();
  for (const s of [-1, 1]) {
    prop.rod(0xb65b28, [0, 0, 0], [0, s * 1.16, 0], 0.08, 0.18, 5);
    prop.rod(ivory, [0, s * 1.16, 0], [0, s * 1.31, 0], 0.18, 0.15, 5);
  }
  const pods = mounts.map((id, i) => {
    const side = i === 0 ? -1 : 1;
    const rotor = prop.mesh();
    rotor.position.set(-5.06, -0.8, side * 2.46);
    const models = {};
    for (const type of Object.keys(engines)) {
      if (type === "empty") continue;
      const pod = enginePod(side, type);
      pod.material = pod.material.clone();
      models[type] = pod;
    }
    let current;
    return (parts, spin) => {
      const part = parts[id] ?? { type: "empty" };
      const { type } = part;
      const health = healthOf(part);
      const next = models[type];
      if (current !== next) {
        if (current) boat.remove(current, rotor);
        if (next) boat.add(next, rotor);
        current = next;
      }
      if (!current) return;
      current.material.color.setRGB(1, 0.25 + health * 0.0075, 0.25 + health * 0.0075);
      rotor.scale.setScalar(type === "light" ? 0.78 : 1);
      if (health > 0) rotor.rotation.x = spin * side;
    };
  });
  const updateBlocks = blocks(boat);
  function updateParts(parts, spin, ghost, view) {
    fade(core, view?.mode === "focus" && view.upper);
    if (parts.hull.type === "hull") {
      if (!core.parent) boat.add(core, wheel, lamp, gull);
    } else if (core.parent) boat.remove(core, wheel, lamp, gull);
    updateBlocks(parts, ghost, spin, view);
    for (const update of pods) update(parts, spin);
  }
  return { boat, updateParts, wheel, gull, lamp };
}
