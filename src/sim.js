// Meters, seconds, Y up. No renderer, wall clock or browser input in this module.
import { Vector3 } from "../vendor/three.core.min.js";

import { crossedGate, gates } from "./course.js";

export const DT = 1 / 60;
const up = new Vector3(0, 1, 0);
export const hooks = [new Vector3(1.65, 4.55, 2.85), new Vector3(1, 3.4, -2.7)];
// World coordinates at the center of each flat island top.
export const islands = [
  { x: 1, y: 0, z: 12, r: 3 },
  { x: -6, y: -6, z: -53, r: 5.6 },
  { x: 43, y: -4, z: -19, r: 5 },
  { x: 30, y: -2, z: 24, r: 5.4 },
];
export const chest = 0.85;

export function createState() {
  return {
    time: 0,
    ship: { pos: new Vector3(), vel: new Vector3(), yaw: 0, turn: 0, altitude: 0 },
    piloting: false,
    passed: 0,
    player: {
      pos: new Vector3(-4.05, 0, 0.95),
      vel: new Vector3(),
      grounded: true,
      onIsland: false,
      airJump: true,
      rope: null,
    },
  };
}

export function anchor(ship, index = 0) {
  if (index.fixed) return index.fixed.clone();
  return (index.local ?? hooks[index]).clone().applyAxisAngle(up, ship.yaw).add(ship.pos);
}

function velocityAt(ship, point) {
  const radius = point.clone().sub(ship.pos);
  return radius.crossVectors(up, radius).multiplyScalar(ship.turn).add(ship.vel);
}

export function toggleHelm(state) {
  if (state.player.grounded && !state.player.onIsland && !state.player.rope)
    state.piloting = !state.piloting;
}

export function attach(state, index = 0) {
  if (state.piloting || (!hooks[index] && !index.fixed && !index.local)) return;
  const { ship, player } = state;
  const offset = player.pos.clone().sub(anchor(ship, index));
  offset.y += chest;
  const length = offset.length();
  if (length > 24) return;
  player.rope = { index, length, pull: player.grounded ? 0.78 : player.rope ? 0.48 : 0 };
  if (player.grounded) {
    if (player.onIsland) player.vel.setScalar(0);
    else player.vel.copy(velocityAt(ship, player.pos));
    player.onIsland = false;
    player.vel.addScaledVector(offset.normalize(), -5);
    player.grounded = false;
  }
}

// A slack line does nothing. A taut line cancels only outward velocity
// relative to its moving endpoint, leaving the tangential swing intact.
export function constrain(player, point, velocity) {
  const axis = player.pos.clone().sub(point);
  axis.y += chest;
  const length = axis.length();
  if (length < player.rope.length || !length) return;
  axis.divideScalar(length);
  player.pos.addScaledVector(axis, player.rope.length - length);
  const outward = player.vel.clone().sub(velocity).dot(axis);
  player.vel.addScaledVector(axis, -Math.max(0, outward));
}

function fly(ship, time, { thrust = 0, steer = 0, lift = 0 }) {
  ship.turn += (-steer * 1.25 - ship.turn) * 3 * DT;
  ship.yaw += ship.turn * DT;
  const forward = new Vector3(Math.cos(ship.yaw), 0, -Math.sin(ship.yaw));
  ship.vel.addScaledVector(forward, thrust * 8 * DT);
  ship.vel.x *= 1 - DT * 0.72;
  ship.vel.z *= 1 - DT * 0.72;
  ship.altitude = Math.max(-12, Math.min(12, ship.altitude + lift * 4 * DT));
  const hover = ship.altitude + 0.23 * Math.sin(time);
  ship.vel.y += (5 * (hover - ship.pos.y) - 2.5 * ship.vel.y) * DT;
  ship.pos.addScaledVector(ship.vel, DT);
}

export function step(state, input = {}) {
  const { player: p, ship, piloting } = state;
  const { x = 0, z = 0, jump = false, reel = 0 } = input;
  state.time += DT;
  const previousY = p.pos.y;
  const deckPoint = p.pos.clone().sub(ship.pos).applyAxisAngle(up, -ship.yaw);
  const before = ship.pos.clone();
  fly(ship, state.time, piloting ? input : {});
  const gate = gates[state.passed];
  if (gate && crossedGate(before, ship.pos, gate)) state.passed++;
  if (piloting) {
    p.pos.set(-3.5, 0, 0.96).applyAxisAngle(up, ship.yaw).add(ship.pos);
    p.vel.copy(velocityAt(ship, p.pos));
    return;
  }
  const move = new Vector3(x, 0, z).clampLength(0, 1);
  if (p.grounded) {
    if (p.onIsland) p.vel.copy(move).multiplyScalar(4.5);
    else {
      // Follow the same point on a rotating deck, retaining its velocity on takeoff.
      const carried = deckPoint.clone().applyAxisAngle(up, ship.yaw).add(ship.pos);
      p.vel.subVectors(carried, p.pos).divideScalar(DT).addScaledVector(move, 4.5);
    }
    if (jump) {
      p.vel.y += 7.5;
      p.grounded = false;
    }
  } else {
    p.vel.addScaledVector(move, DT * (p.rope ? 13 : 6));
    p.vel.multiplyScalar(1 - DT * 0.22);
    if (jump && p.airJump && !p.rope) {
      p.vel.y = 7.5;
      p.airJump = false;
    }
  }
  p.vel.y -= 16 * DT;
  p.pos.addScaledVector(p.vel, DT);
  if (p.rope) {
    // The initial short pull lifts a grounded player clear of the deck.
    const line = p.rope;
    const rate = reel || (line.pull > 0 ? -1 : 0);
    line.pull -= DT;
    line.length = Math.max(1.2, Math.min(24, line.length + rate * DT * 5));
    const point = anchor(ship, line.index);
    constrain(p, point, line.index.fixed ? new Vector3() : velocityAt(ship, point));
  }
  const local = p.pos.clone().sub(ship.pos).applyAxisAngle(up, -ship.yaw);
  p.grounded =
    deckPoint.y >= -0.001 &&
    local.y <= 0.00001 &&
    Math.abs(local.x) <= 4.65 &&
    Math.abs(local.z) <= 1.55;
  if (p.grounded) {
    p.pos.y = ship.pos.y;
    p.vel.y = ship.vel.y;
  }
  p.onIsland = false;
  for (const { x, y, z, r } of islands) {
    if (previousY >= y && p.pos.y <= y && Math.hypot(p.pos.x - x, p.pos.z - z) <= r) {
      p.pos.y = y;
      p.vel.y = 0;
      p.onIsland = true;
      p.grounded = true;
      break;
    }
  }
  if (local.y < -30) {
    p.pos.set(-4.05, 0, 0.95).applyAxisAngle(up, ship.yaw).add(ship.pos);
    p.vel.copy(ship.vel);
    p.rope = null;
    p.grounded = true;
  }
  if (p.grounded) p.airJump = true;
}
