import { Vector3 } from "../vendor/three.core.min.js";

// Gate centers are given at deck height. The aiming point is mid-hull.
export const gates = [new Vector3(32, 0, 0), new Vector3(76, 8, -14), new Vector3(122, -3, 4)];
export const radius = 8;

// Test where the deck crossed the gate plane, in either direction.
export function crossedGate(from, to, gate) {
  if (from.x === to.x) return false;
  const t = (gate.x - from.x) / (to.x - from.x);
  if (t <= 0 || t > 1) return false;
  return from.clone().lerp(to, t).distanceTo(gate) <= radius;
}

export function guidance(ship, index) {
  const gate = gates[index];
  if (!gate) return "Course complete · Free flight";
  const { x, y, z } = gate.clone().sub(ship.pos);
  const turn = Math.atan2(z, x) + ship.yaw;
  const angle = Math.round((Math.atan2(Math.sin(turn), Math.cos(turn)) * 180) / Math.PI);
  const steering = Math.abs(angle) < 4 ? "↑" : `${angle < 0 ? "←" : "→"} ${Math.abs(angle)}°`;
  const level =
    Math.abs(y) < 3 ? "" : ` · ${y > 0 ? "Climb" : "Descend"} ${Math.round(Math.abs(y))} m`;
  return `Ring ${index + 1}/${gates.length} · ${steering} · ${Math.ceil(Math.hypot(x, z))} m${level}`;
}
