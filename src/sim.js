// Meters, seconds, Y up. No renderer, wall clock or browser input in this module.
import { Vector3 } from "../vendor/three.core.min.js";

import { crossedGate, gates } from "./course.js";

export const DT = 1 / 60;
const up = new Vector3(0, 1, 0);
const hook = new Vector3(0, 6.4, 2.15);
export const chest = 0.85;

export function createState() {
  return {
    time: 0,
    ship: { pos: new Vector3(), vel: new Vector3(), yaw: 0, turn: 0, altitude: 0 },
    piloting: false,
    passed: 0,
    player: {
      pos: new Vector3(-3, 0, 0.95),
      vel: new Vector3(),
      facing: 1.35,
      grounded: true,
      rope: null,
    },
  };
}

export function anchor(ship) {
  return hook.clone().applyAxisAngle(up, ship.yaw).add(ship.pos);
}

function velocityAt(ship, point) {
  const radius = point.clone().sub(ship.pos);
  return radius.crossVectors(up, radius).multiplyScalar(ship.turn).add(ship.vel);
}

export function toggleHelm(state) {
  if (state.player.grounded && !state.player.rope) state.piloting = !state.piloting;
}

export function attach(state) {
  if (state.piloting) return;
  const { ship, player } = state;
  const offset = player.pos.clone().sub(anchor(ship));
  offset.y += chest;
  const length = offset.length();
  if (length > 24) return;
  player.rope = { length, pull: player.grounded ? 0.32 : 0 };
  if (player.grounded) {
    player.vel.copy(velocityAt(ship, player.pos)).addScaledVector(offset.normalize(), -5);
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
  const deckPoint = p.pos.clone().sub(ship.pos).applyAxisAngle(up, -ship.yaw);
  const before = ship.pos.clone();
  fly(ship, state.time, piloting ? input : {});
  const gate = gates[state.passed];
  if (gate && crossedGate(before, ship.pos, gate)) state.passed++;
  if (piloting) {
    p.pos.set(-3, 0, 0.55).applyAxisAngle(up, ship.yaw).add(ship.pos);
    p.facing = ship.yaw + Math.PI / 2;
    p.vel.copy(velocityAt(ship, p.pos));
    return;
  }
  const move = new Vector3(x, 0, z).clampLength(0, 1);
  if (move.lengthSq()) p.facing = Math.atan2(x, z);
  else if (p.grounded) p.facing += ship.turn * DT;
  if (p.grounded) {
    // Follow the same point on a rotating deck, retaining its velocity on takeoff.
    const carried = deckPoint.clone().applyAxisAngle(up, ship.yaw).add(ship.pos);
    p.vel.subVectors(carried, p.pos).divideScalar(DT).addScaledVector(move, 4.5);
    if (jump) {
      p.vel.y += 7.5;
      p.grounded = false;
    }
  } else {
    p.vel.addScaledVector(move, DT * (p.rope ? 13 : 6));
    p.vel.multiplyScalar(1 - DT * 0.22);
  }
  p.vel.y -= 16 * DT;
  p.pos.addScaledVector(p.vel, DT);
  if (p.rope) {
    // The initial short pull lifts a grounded player clear of the deck.
    const line = p.rope;
    const rate = reel || (line.pull > 0 ? -1 : 0);
    line.pull -= DT;
    line.length = Math.max(1.2, Math.min(24, line.length + rate * DT * 5));
    const point = anchor(ship);
    constrain(p, point, velocityAt(ship, point));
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
  if (local.y < -30) {
    p.pos.set(-3, 0, 0.95).applyAxisAngle(up, ship.yaw).add(ship.pos);
    p.vel.copy(ship.vel);
    p.rope = null;
    p.grounded = true;
  }
}
