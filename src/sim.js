// Meters, seconds, Y up. No renderer, wall clock or browser input in this module.
import { Vector3 } from "../vendor/three.core.min.js";

export const DT = 1 / 60;
export const hook = new Vector3(0, 6.4, 2.15);
export const chest = 0.85;

export function createState() {
  return {
    time: 0,
    ship: { pos: new Vector3(), vel: new Vector3() },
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
  return hook.clone().add(ship.pos);
}

export function attach(state) {
  const { ship, player } = state;
  const offset = player.pos.clone().sub(anchor(ship));
  offset.y += chest;
  const length = offset.length();
  if (length > 24) return;
  player.rope = { length, pull: player.grounded ? 0.32 : 0 };
  if (player.grounded) {
    player.vel.copy(ship.vel).addScaledVector(offset.normalize(), -5);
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

export function step(state, { x = 0, z = 0, jump = false, reel = 0 } = {}) {
  const { player: p, ship } = state;
  state.time += DT;
  const previousY = p.pos.y - ship.pos.y;
  // Damped lift around a gently varying hover height.
  ship.vel.y += (5 * (0.23 * Math.sin(state.time) - ship.pos.y) - 2.5 * ship.vel.y) * DT;
  ship.pos.addScaledVector(ship.vel, DT);

  const move = new Vector3(x, 0, z).clampLength(0, 1);
  if (move.lengthSq()) p.facing = Math.atan2(x, z);
  if (p.grounded) {
    p.vel.copy(ship.vel).addScaledVector(move, 4.5);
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
    constrain(p, anchor(ship), ship.vel);
  }
  const local = p.pos.clone().sub(ship.pos);
  p.grounded =
    previousY >= -0.001 && local.y <= 0 && Math.abs(local.x) <= 4.65 && Math.abs(local.z) <= 1.55;
  if (p.grounded) {
    p.pos.y = ship.pos.y;
    p.vel.y = ship.vel.y;
  }
  if (local.y < -30) {
    p.pos.copy(ship.pos).add(new Vector3(-3, 0, 0.95));
    p.vel.copy(ship.vel);
    p.rope = null;
    p.grounded = true;
  }
}
