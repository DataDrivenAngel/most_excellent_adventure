import { engines, healthOf, pieces } from "./hull.js";
import { Model } from "./shapes.js";

export function fade(mesh, faded) {
  const material = mesh.material;
  if (material.transparent === faded) return;
  material.transparent = faded;
  material.opacity = faded ? 0.24 : 1;
  material.depthWrite = !faded;
  material.needsUpdate = true;
}

function deck(type) {
  const m = new Model();
  m.box(0x663725, [0, -0.15, 0], [0.99, 0.16, 0.99]);
  for (let i = 0; i < 4; i++) {
    const z = (i - 1.5) * 0.25;
    m.box(i % 2 ? 0xd58b47 : 0xe8a455, [0, -0.04, z], [0.99, 0.08, 0.241]);
    for (const x of [-0.4, 0.4]) m.box(0x684135, [x, 0, z], [0.035, 0.008, 0.035]);
  }
  for (const z of [-0.49, 0.49]) m.box(0xeab153, [0, -0.1, z], [1, 0.04, 0.024]);
  if (type === "keel") m.box(0x18465a, [0, -0.43, 0], [1, 0.56, 0.64]);
  if (type === "beam") m.box(0x286070, [0, -0.155, 0], [0.44, 0.16, 1.01]);
  if (type === "riser") {
    for (const z of [-0.37, 0.37]) m.box(0x82412a, [0, -1, z], [0.16, 2, 0.16]);
    m.box(0xc89755, [0, -1, 0], [0.12, 1.92, 0.1], [0.4, 0, 0]);
  }
  if (type === "helm") helm(m);
  if (type === "sail") rig(m);
  return m.mesh();
}

function access(type) {
  const m = new Model();
  const oak = 0x814328,
    brass = 0xffbd58,
    blue = 0x156677;
  if (type === "hatch") {
    for (const side of [-1, 1]) {
      m.box(blue, [side * 0.455, -0.06, 0], [0.09, 0.12, 1]);
      m.box(brass, [0, -0.04, side * 0.455], [0.82, 0.08, 0.09]);
    }
  } else if (type === "ladder") {
    for (const side of [-1, 1]) m.box(blue, [0.32, -1, side * 0.34], [0.09, 2, 0.09]);
    for (let i = 0; i < 8; i++)
      m.rod(brass, [0.3, -0.13 - 0.25 * i, -0.34], [0.3, -0.13 - 0.25 * i, 0.34], 0.038);
  } else {
    const stairs = type === "stairs",
      run = stairs ? 1 : 2;
    for (const side of [-1, 1]) {
      const z = side * 0.425;
      m.rod(blue, [0.46 - run, -1.96, z], [0.46, -0.06, z], 0.06);
    }
    for (let i = 0; i < 10; i++) {
      const t = (i + 0.5) / 10;
      const rot = stairs ? 0 : Math.PI / 4;
      m.box(
        i % 2 ? 0xd68d45 : 0xf0af60,
        [0.5 - t * run, -2 * t - (stairs ? 0 : 0.06), 0],
        [stairs ? 0.125 : 0.28, 0.09, 0.94],
        [0, 0, rot],
      );
      if (stairs) m.box(oak, [0.46 - t, -2 * t - 0.1, 0], [0.04, 0.15, 0.9]);
    }
    m.box(brass, [0.465, -0.035, 0], [0.07, 0.07, 0.98]);
  }
  return m.mesh();
}

// Reuse geometry between identical parts and remove stale raycast targets.
export function blocks(boat) {
  const panel = new Model();
  panel.box(0x276679, [0, -0.48, 0], [1.3, 0.13, 0.99], [0, 0, -0.785]);
  panel.box(0xe5a543, [-0.42, -0.05, 0], [0.14, 0.15, 1]);
  const pillar = new Model();
  pillar.box(0x844222, [0, -0.1, 0], [0.18, 1.8, 0.18]);
  for (const h of [-0.92, 0.66]) pillar.box(0xe7ad42, [0, h, 0], [0.28, 0.14, 0.28]);
  const models = {
    stairs: access("stairs"),
    ramp: access("ramp"),
    ladder: access("ladder"),
    hatch: access("hatch"),
    pillar: pillar.mesh(),
    tile: deck(),
    helm: deck("helm"),
    sail: deck("sail"),
    cruise: pod(engines.cruise),
    racing: pod(engines.racing),
    light: pod(engines.light),
    keel: deck("keel"),
    beam: deck("beam"),
    riser: deck("riser"),
    panel: panel.mesh(),
    crate: crate(),
    lift: liftPod(false),
    liftLight: liftPod(true),
  };
  const attached = new Map();
  const fan = new Model();
  fan.box(0xd2985c, [0, 0, 0], [0.065, 0.83, 0.088]);
  fan.rock(0xffdc96, [0, 0, 0], [0.09, 0.09, 0.09]);
  const rotor = fan.mesh();
  const rotors = new Map();
  return (parts, ghost, spin, view) => {
    for (const [id, blade] of rotors) {
      if (!engines[parts[id]?.type]) {
        boat.remove(blade);
        rotors.delete(id);
      }
    }
    for (const [id, mesh] of attached) {
      if (id === "preview" ? ghost : parts[id]?.x !== undefined) continue;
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
      if (id !== "preview" && engines[p.type]) {
        if (!rotors.has(id)) {
          const blade = rotor.clone();
          blade.userData.part = id;
          rotors.set(id, blade);
          boat.add(blade);
        }
        const blade = rotors.get(id);
        blade.position.set(p.x - 0.46, p.y - 0.32, p.z);
        if (healthOf(p)) blade.rotation.x = spin;
      }
      mesh.geometry = source.geometry;
      mesh.position.set(p.x, p.y, p.z);
      if (view?.mode === "split" && p.y) mesh.position.y += p.y;
      if (id !== "preview") fade(mesh, view?.mode === "focus" && Boolean(p.y) !== view.upper);
      mesh.rotation.y = (-p.rotation * Math.PI) / 2;
      if (id === "preview") {
        mesh.material.transparent = true;
        mesh.material.opacity = 0.68;
        mesh.material.vertexColors = false;
        mesh.material.color.set(p.invalid ? 0xff5641 : 0x53ffd8);
        mesh.position.y += 0.025;
      } else if (p.material === "metal") {
        // Metal parts read as cool, shiny steel and still darken as they take damage.
        const wear = 0.55 + healthOf(p) * 0.0045;
        mesh.material.color.setRGB(wear * 0.8, wear * 0.86, wear);
        mesh.material.metalness = 0.9;
        mesh.material.roughness = 0.35;
      } else {
        const wear = healthOf(p) * 0.006;
        mesh.material.color.setRGB(1, 0.4 + wear, 0.4 + wear);
      }
    }
  };
}

// A banded wooden cargo crate that sits on the deck. Contents only change its
// mass (see parts.js); the model is the same loaded or empty.
function crate() {
  const m = new Model();
  m.box(0x8a5a2b, [0, -0.25, 0], [0.82, 0.5, 0.82]);
  for (const y of [-0.12, -0.38]) m.box(0xc38a44, [0, y, 0], [0.86, 0.08, 0.86]);
  for (const sx of [-0.38, 0.38])
    for (const sz of [-0.38, 0.38]) m.box(0x4a3326, [sx, -0.25, sz], [0.08, 0.54, 0.08]);
  return m.mesh();
}

// An upward lift pod: a teal dome over a casing, with side vents and a deck foot.
// The light pod is a smaller, paler version of the same shape.
function liftPod(small) {
  const s = small ? 0.72 : 1;
  const dome = small ? 0x5aa0c8 : 0x3f7fb0;
  const m = new Model();
  m.rod(0x2a3550, [0, -0.46, 0], [0, 0.2 * s, 0], 0.26 * s, 0.3 * s, 14);
  m.rock(dome, [0, 0.3 * s, 0], [0.33 * s, 0.26 * s, 0.33 * s]);
  for (const side of [-1, 1]) m.box(0xffcf6a, [side * 0.3 * s, -0.2, 0], [0.06, 0.4, 0.3]);
  m.box(0x673727, [0, -0.5, 0], [0.8, 0.14, 0.8]);
  return m.mesh();
}

function pod(engine) {
  const m = new Model();
  const tube = (color, x, r, length) =>
    m.rod(color, [x, -0.32, 0], [x + length, -0.32, 0], r, r, 12);
  tube(engine.color, -0.36, 0.31, 0.72);
  for (const x of [-0.38, 0.24]) tube(0xffbd54, x, 0.34, 0.085);
  tube(0x282039, -0.42, 0.22, 0.05);
  m.box(0x673727, [0, -0.14, 0], [0.18, 0.18, 1]);
  m.box(0x673727, [0, -0.14, 0], [1, 0.18, 0.18]);
  m.rock(0xffcb63, [0.34, -0.32, 0], [0.15, 0.26, 0.26]);
  return m.mesh();
}
function rig(m) {
  m.rod(0x603628, [0, 0, 0], [0, 4.8, 0], 0.1, 0.065);
  for (const side of [-1, 1]) {
    m.rod(0x72402b, [0, 3.6, 0], [0, 3.6, side * 1.9], 0.06);
    m.rod(0x372733, [0, 4.75, 0], [0, 3.6, side * 1.9], 0.022);
    m.rock(0xffcb54, [0, 3.6, side * 1.9], [0.14, 0.14, 0.14]);
  }
  // A fore-and-aft sail keeps the helm's sightline clear.
  const at = (i, j) => {
    const t = i / 8,
      u = j / 6;
    return [
      -0.05 - u * (2.35 - 1.72 * t),
      1.98 + t * 2.48,
      -0.08 - 0.42 * Math.sin(u * Math.PI) * Math.sin(t * Math.PI),
    ];
  };
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 6; j++) {
      m.face(
        i === 1 || i === 6 ? 0xffe9bb : j % 2 ? 0xd43525 : 0xf65329,
        at(i, j),
        at(i + 1, j),
        at(i + 1, j + 1),
        at(i, j + 1),
      );
    }
  m.rod(0x683929, at(0, 0), at(0, 6), 0.045);
  m.face(0xffbd4f, [0, 4.8, 0], [-1.2, 4.7, 0], [0, 4.48, 0]);
}
function helm(m) {
  m.box(0x76402b, [0.37, 0.48, 0], [0.15, 0.96, 0.17]);
  const at = (i, r) => [0.31, 1 + Math.sin((i * Math.PI) / 6) * r, Math.cos((i * Math.PI) / 6) * r];
  for (let i = 0; i < 12; i++) {
    m.rod(0xffb144, at(i, 0.29), at(i + 1, 0.29), 0.035);
    if (i % 2 === 0) m.rod(0x542736, at(i, 0), at(i, 0.39), 0.023);
  }
  m.rock(0xffbd54, [0.3, 1, 0], [0.09, 0.09, 0.09]);
}
