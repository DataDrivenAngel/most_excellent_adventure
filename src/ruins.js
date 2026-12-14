import { Model, weather } from "./shapes.js";
import { groundAt } from "./terrain.js";

const stations = [
  { x: 25, z: 23, inscription: "West watch · Keep the last beacon lit." },
  { x: 41, z: -19, inscription: "East watch · No answer since the storm.", broken: true },
];

export function inscriptionAt(pos) {
  return stations.find(({ x, z }) => Math.hypot(x - pos.x, z - pos.z) < 5)?.inscription;
}

export function addRuins(land) {
  for (const { x, z, broken } of stations) {
    const m = new Model();
    const stone = [0xbfa782, 0x938a72, 0xd4bd97];
    const patina = 0x26736c,
      gold = 0xffb63e;
    const y = groundAt(x, z);
    const yaw = Math.atan2(-x, -z);
    for (const side of [-1, 1]) {
      const u = side * 2.2;
      const floor = groundAt(x + u * Math.cos(yaw), z - u * Math.sin(yaw)) - y;
      const height = broken && side === 1 ? 1 : 3.6;
      const bottom = Math.min(floor - 0.45, height - 0.5);
      m.box(stone[1], [u, floor, 0], [1.8, 0.7, 1.7]);
      const count = broken && side === 1 ? 2 : 6;
      const h = (height - bottom) / count;
      for (let i = 0; i < count; i++) {
        m.box(stone[i % 3], [u, bottom + h * (i + 0.5), 0], [1.08, h - 0.018, 1.05]);
      }
      m.box(patina, [u, height - 0.18, 0], [1.3, 0.22, 1.2]);
      m.box(stone[2], [u, height, 0], [1.55, 0.21, 1.35]);
      if (height > 2) {
        m.box(patina, [u, 2.53, 0.53], [0.6, 0.6, 0.08], [0, 0, Math.PI / 4]);
        m.box(gold, [u, 2.53, 0.58], [0.29, 0.29, 0.07], [0, 0, Math.PI / 4]);
      }
    }
    for (let i = 0; i < 11; i++) {
      const angle = (Math.PI * (i + 0.5)) / 11;
      if (broken && i < 9) {
        const u = 3.4 + (i % 3) * 0.86,
          v = (Math.floor(i / 3) - 1) * 1.24;
        const floor = groundAt(
          x + u * Math.cos(yaw) + v * Math.sin(yaw),
          z - u * Math.sin(yaw) + v * Math.cos(yaw),
        );
        m.box(stone[i % 3], [u, floor - y + 0.17, v], [0.81, 0.75, 1.1], [0.2, i * 0.38, 0.24]);
      } else {
        m.box(
          stone[i % 3],
          [2.2 * Math.cos(angle), 3.6 + 2.2 * Math.sin(angle), 0],
          [i === 5 ? 1.48 : 1.08, 0.66, 1.04],
          [0, 0, angle],
        );
      }
    }
    if (!broken) {
      m.rod(patina, [0, 4.42, 0], [0, 5.28, 0], 0.045);
      m.rock(gold, [0, 4.25, 0], [0.3, 0.53, 0.3]);
    }
    const arch = weather(m.mesh());
    arch.position.set(x, y, z);
    arch.rotation.y = yaw;
    land.add(arch);
  }
}
