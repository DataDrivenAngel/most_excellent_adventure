import { angleOfAttack, apparentSpeed, apparentWind, sailDrag, sailLift } from "./aero.js";
import { along, custom, deckHeight, incline, inSupport, moduleOf, supported } from "./hull.js";
import { LIFT, liftCapacity, loadWeight, remainingLift, withinLiftLimit } from "./lift.js";
import { damage, starter, stats } from "./parts.js";
// Meters, seconds, Y up. No renderer, wall clock or browser input in this module.

import { Vector3 } from "../vendor/three.core.min.js";
import { readCommands, readInput } from "./commands.js";
import { collide } from "./contact.js";
import { ceilingAt, groundAt, nearestDock } from "./terrain.js";

export const DT = 1 / 60;
const bow = new Vector3(1, 0, 0);
const up = new Vector3(0, 1, 0);
export const hooks = [new Vector3(1.65, 4.55, 2.85), new Vector3(1, 3.4, -2.7)];
export const chest = 0.85;
const HEAD = 1.95;
// Effective sail area in m^2 for the aero force model.
const SAIL_AREA = 12;
// Fraction of the cross-track (sideways) sail force that reaches the hull as
// leeway; the keel resists the rest. shortcut: constant, not a function of hull
// shape or speed - refine when the hull models lateral resistance.
const SAIL_LEEWAY = 0.35;
// Mooring limits: the ship must be this slow (m/s) and this close in altitude
// (m) to a dock to moor. shortcut: fixed thresholds, not tuned per hull size.
const MOOR_MAX_SPEED = 2;
const MOOR_MAX_RISE = 4;

// Try to moor to the nearest dock. Succeeds only when a dock is within its
// radius horizontally, close enough in altitude, and the ship is slow; then the
// ship holds that berth until unmoored. Returns whether it moored.
export function moor(state) {
  const { ship } = state;
  const dock = nearestDock(ship.pos.x, ship.pos.z);
  if (!dock) return false;
  const reach = Math.hypot(ship.pos.x - dock.x, ship.pos.z - dock.z);
  if (reach > dock.r || Math.abs(ship.pos.y - dock.y) > MOOR_MAX_RISE) return false;
  if (ship.vel.length() > MOOR_MAX_SPEED) return false;
  ship.moored = { x: ship.pos.x, y: ship.pos.y, z: ship.pos.z };
  ship.vel.setScalar(0);
  ship.turn = 0;
  return true;
}

// Release a moored ship so it answers wind, lift and the pilot again.
export function unmoor(state) {
  state.ship.moored = null;
}

export function createState() {
  return {
    // Whole fixed ticks since creation. `time` stays a running sum of DT so
    // existing results are unchanged; use `tick` to order and stamp events.
    tick: 0,
    time: 0,
    ship: {
      pos: new Vector3(),
      vel: new Vector3(),
      yaw: 0,
      turn: 0,
      bank: 0,
      rollRate: 0,
      drive: 0,
      altitude: 0,
      impact: null,
      parts: starter(),
      spin: 0,
      wind: new Vector3(),
      sailTrim: 0, // heading offset applied to the sail, radians (0 = sheeted to the hull)
      reef: 1, // sail-area factor in [0, 1] (1 = full sail)
      moored: null, // { x, y, z } berth while moored to a dock, else null
    },
    piloting: false,
    player: {
      pos: new Vector3(-4.05, 0, 0.95),
      vel: new Vector3(),
      run: new Vector3(),
      grounded: true,
      onIsland: false,
      airJump: true,
      rope: null,
    },
  };
}

export function deckLocal(ship, point) {
  return point.clone().sub(ship.pos).applyAxisAngle(up, -ship.yaw).applyAxisAngle(bow, -ship.bank);
}

function deckWorld(ship, point) {
  return point.clone().applyAxisAngle(bow, ship.bank).applyAxisAngle(up, ship.yaw).add(ship.pos);
}

export function anchor(ship, index = 0) {
  if (index.fixed) return index.fixed.clone();
  if (index.local) {
    const part = ship.parts[index.part];
    return deckWorld(ship, part?.x !== undefined ? index.local.clone().add(part) : index.local);
  }
  if (custom(ship.parts)) {
    const mast = moduleOf(ship.parts, "sail");
    return deckWorld(ship, new Vector3(0, 3.6, index === 0 ? 1.9 : -1.9).add(mast));
  }
  return deckWorld(ship, hooks[index]);
}

function velocityAt(ship, point) {
  const radius = point.clone().sub(ship.pos);
  const angular = bow
    .clone()
    .applyAxisAngle(up, ship.yaw)
    .multiplyScalar(ship.rollRate)
    .addScaledVector(up, ship.turn);
  return angular.cross(radius).add(ship.vel);
}

export function nearbyLadder(state) {
  const { player, ship } = state;
  if (!player.grounded || player.onIsland || state.piloting || player.rope || player.climb) return;
  const feet = deckLocal(ship, player.pos);
  for (const p of Object.values(ship.parts)) {
    if (p.type !== "ladder") continue;
    const high = along(p, 1);
    const down = feet.y > 1.99;
    const start = down ? high : p;
    if ((down || Math.abs(feet.y) < 0.01) && Math.hypot(start.x - feet.x, start.z - feet.z) < 0.74)
      return { p, high, down };
  }
}

export function climbLadder(state) {
  const ladder = nearbyLadder(state);
  if (!ladder) return;
  const { player, ship } = state;
  player.climb = { ...ladder, from: deckLocal(ship, player.pos), progress: 0 };
  player.grounded = false;
  player.run.setScalar(0);
}

function climbStep(ship, player) {
  const { p, high, from, down } = player.climb;
  const t = Math.min(1, player.climb.progress + DT / 1.05);
  player.climb.progress = t;
  const rise = down ? Math.max(0, 1.25 * (1 - t)) : t * 1.25;
  const point = new Vector3(p.x, 2 * Math.min(1, rise), p.z);
  const landing = new Vector3(high.x, 2, high.z);
  if (down) point.lerp(from, Math.max(0, 1 - t * 5));
  else if (t < 0.2) point.lerp(from, 1 - t * 5);
  else point.lerp(landing, Math.max(0, 5 * t - 4));
  player.pos.copy(deckWorld(ship, point));
  player.vel.copy(velocityAt(ship, player.pos));
  if (t === 1) {
    player.climb = null;
    player.grounded = true;
    player.airJump = true;
  }
}

export function toggleHelm(state) {
  if (state.player.grounded && !state.player.onIsland && !state.player.rope)
    state.piloting = !state.piloting;
}

export function attach(state, index = 0) {
  if (state.player.climb || state.piloting || (!hooks[index] && !index.fixed && !index.local))
    return;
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
    player.vel.add(player.run).addScaledVector(offset.normalize(), -5);
    player.vel.y = Math.max(player.vel.y, 3);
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

// True when the ship carries a mast or sail to drive. The fixed starter rig is
// the "mast" part; a custom hull raises a "sail" module.
function hasMast(parts) {
  return parts.mast?.type === "mast" || moduleOf(parts, "sail") !== undefined;
}

// Installed lift pods as { type, health }, read from the ship's parts. An empty
// list means no pods fitted, and fly keeps the original hover behaviour.
function liftPods(parts) {
  const pods = [];
  for (const p of Object.values(parts)) {
    if (LIFT[p.type] !== undefined) pods.push({ type: p.type, health: p.health });
  }
  return pods;
}

function fly(ship, time, { thrust = 0, steer = 0, lift = 0 }) {
  if (ship.moored) {
    // Moored to a dock: hold the berth, cancelling wind and gravity drift.
    // shortcut: a hard hold (snaps velocity to zero and re-seats the berth);
    // a sprung mooring line that lets the hull swing is a follow-up.
    ship.vel.setScalar(0);
    ship.pos.set(ship.moored.x, ship.moored.y, ship.moored.z);
    ship.turn = 0;
    return;
  }
  const handling = stats(ship.parts);
  ship.drive += (thrust - ship.drive) * DT * 2.8;
  ship.spin += (4 + ship.drive * 24) * DT;
  ship.turn += (-steer * handling.turn + handling.bias * ship.drive - ship.turn) * 3 * DT;
  ship.yaw += ship.turn * DT;
  const forward = new Vector3(Math.cos(ship.yaw), 0, -Math.sin(ship.yaw));
  ship.vel.addScaledVector(forward, ship.drive * handling.acceleration * DT);
  const tilt = -ship.turn * (0.055 + Math.min(0.12, Math.abs(ship.vel.dot(forward)) * 0.018));
  // High loads reduce the righting moment. Keep enough restoring force for
  // even a fully covered upper deck to recover when the pilot lets go.
  const stability = 1 - Math.min(0.44, Math.max(0, handling.height) * 0.52);
  ship.rollRate += (16 * (tilt - stability * ship.bank) - 5.6 * stability * ship.rollRate) * DT;
  ship.bank += ship.rollRate * DT;
  ship.vel.x *= 1 - DT * handling.drag;
  ship.vel.z *= 1 - DT * handling.drag;
  // Sail force: a set wind and a raised mast drive the hull. Zero wind
  // contributes nothing (early skip), so engine-only trials stay byte-for-byte
  // unchanged. Drag drives a dead run (downwind), lift drives a reach; the
  // along-heading part is forward drive and the cross part is leeway.
  const wind = ship.wind;
  if ((wind.x || wind.z) && hasMast(ship.parts)) {
    const apparent = apparentWind(wind, { x: ship.vel.x, z: ship.vel.z });
    const speed = apparentSpeed(apparent);
    if (speed > 1e-9) {
      // Trim offsets the sail's chord from the hull heading; reef scales the
      // working area. Defaults (0, 1) leave the force exactly as before.
      const trim = ship.sailTrim ?? 0;
      const area = SAIL_AREA * (ship.reef ?? 1);
      const aoa = angleOfAttack(apparent, -ship.yaw + trim);
      const liftN = sailLift(speed, aoa, area);
      const dragN = sailDrag(speed, aoa, area);
      const dirx = apparent.x / speed;
      const dirz = apparent.z / speed;
      // Drag acts downwind; lift 90 degrees from it. Combine into one force.
      const fx = dragN * dirx - liftN * dirz;
      const fz = dragN * dirz + liftN * dirx;
      // Split into drive (along the heading) and leeway (across it). Drive is
      // applied in full; only SAIL_LEEWAY of the cross force reaches the hull.
      const crossx = -forward.z; // starboard unit in the x-z plane
      const crossz = forward.x;
      const along = fx * forward.x + fz * forward.z;
      const cross = fx * crossx + fz * crossz;
      const ax = along * forward.x + SAIL_LEEWAY * cross * crossx;
      const az = along * forward.z + SAIL_LEEWAY * cross * crossz;
      ship.vel.x += (ax / handling.mass) * DT;
      ship.vel.z += (az / handling.mass) * DT;
    }
  }
  const pods = liftPods(ship.parts);
  if (pods.length === 0) {
    // No lift pods fitted: original hover/altitude behaviour, unchanged.
    ship.altitude = Math.max(-12, Math.min(12, ship.altitude + lift * handling.climb * DT));
  } else {
    const capacity = liftCapacity(pods);
    const weight = loadWeight(handling.mass);
    if (withinLiftLimit(capacity, weight)) {
      // Enough lift to answer the pilot: climb, hold or descend on command.
      ship.altitude = Math.max(-12, Math.min(12, ship.altitude + lift * handling.climb * DT));
    } else {
      // Overloaded: the lift deficit forces a descent the pilot cannot arrest,
      // and a bigger shortfall sinks faster. remainingLift is negative here.
      const deficit = -remainingLift(capacity, weight) / weight; // fraction in (0, 1]
      ship.altitude = Math.max(-12, ship.altitude - deficit * handling.climb * DT);
    }
  }
  const hover = ship.altitude + 0.32 * Math.sin(time * 1.1) + 0.12 * Math.sin(time * 1.87);
  ship.vel.y += (4.4 * (hover - ship.pos.y) - 2.15 * ship.vel.y) * DT;
  ship.pos.addScaledVector(ship.vel, DT);
}

function station(ship, helm) {
  const tile = custom(ship.parts) && moduleOf(ship.parts, "helm");
  if (tile) return new Vector3(tile.x - 0.16, tile.y, tile.z);
  return helm ? new Vector3(-3.5, 0, 0.96) : new Vector3(-4.05, 0, 0.95);
}

export function install(state, parts, replace) {
  const { player, ship } = state;
  ship.parts = parts;
  ship.impact = null;
  player.rope = null;
  player.climb = null;
  if (replace || state.piloting) {
    player.pos.copy(deckWorld(ship, station(ship, state.piloting)));
    player.run.setScalar(0);
    player.vel.copy(velocityAt(ship, player.pos));
    player.grounded = true;
    player.onIsland = false;
    player.airJump = true;
  }
}

// Resolve contacts in the moving ship frame after the rope has pulled the player.
// Leave the ladder opening and hatches clear. A walking passenger can step off
// the last tread, while an airborne passenger cannot pass through the floor.
function passengerContact(ship, player, from, to, walking) {
  const parts = ship.parts;
  const { x, y, z } = to;
  const slope = walking ? incline(parts, to, ship.bank) : null;
  if (inSupport(parts, to) || (walking && slope !== null && slope - from.y > 0.26)) {
    to.x = from.x;
    to.z = from.z;
    player.run.setScalar(0);
  }
  for (const h of [0, 2]) {
    const ceiling = h - 0.23 - 1.72;
    if (from.y >= h - 0.001 || to.y <= ceiling || !supported(parts, to.x, to.z, h)) continue;
    if (walking && h === 2 && from.y > 1.74) continue;
    if (from.y <= ceiling + 0.001) {
      to.y = ceiling;
      player.vel.y = Math.min(player.vel.y, velocityAt(ship, player.pos).y);
    } else if (!supported(parts, from.x, from.z, h)) {
      to.x = from.x;
      to.z = from.z;
    }
  }
  if (to.x !== x || to.y !== y || to.z !== z) player.pos.copy(deckWorld(ship, to));
}

// Apply this tick's validated commands before any movement, through the same
// rules as the offline wrappers. A command whose rules are not met does nothing.
function perform(state, commands) {
  for (const { type, anchor } of readCommands(commands, state.ship.parts, hooks.length)) {
    if (type === "helm") toggleHelm(state);
    else if (type === "grapple") attach(state, anchor);
    else if (type === "release") state.player.rope = null;
    else if (type === "climb") climbLadder(state);
  }
}

// Advance one fixed tick. `commands` holds the actions stamped with the current
// `state.tick`; see src/commands.js for the format.
export function step(state, raw = {}, commands = []) {
  perform(state, commands);
  const { player, ship, piloting } = state;
  const input = readInput(raw);
  state.tick += 1;
  state.time += DT;
  // Read the passenger's footing against the ship's pose before the ship moves.
  const origin = footing(ship, player);
  stepShip(ship, state.time, piloting ? input : {});
  stepPlayer(ship, player, piloting, input, origin);
}

// Where a passenger stands at the start of a tick, before any ship moves.
export function footing(ship, player) {
  return {
    y: player.pos.y,
    floor: groundAt(player.pos.x, player.pos.z),
    deck: deckLocal(ship, player.pos),
  };
}

// Move one ship for a tick: flight from an already-authorized helm command,
// then island contact and damage. Reads no player or seat state.
export function stepShip(ship, time, helm) {
  fly(ship, time, helm);
  const contact = collide(ship);
  if (contact && contact.speed > 1) {
    damage(ship.parts, contact);
    ship.impact = { ...contact, until: time + 1.5 };
  }
  if (ship.impact && time >= ship.impact.until) ship.impact = null;
}

// Move one passenger for a tick against the ship's new pose. `origin` is that
// passenger's footing() taken before the ship moved; `atHelm` says whether this
// passenger holds the helm.
export function stepPlayer(ship, p, atHelm, input, origin) {
  const { x, z, jump, reel } = input;
  const { y: previousY, floor: previousFloor, deck: deckPoint } = origin;
  if (p.climb) return climbStep(ship, p);
  if (atHelm) {
    p.run.setScalar(0);
    p.pos.copy(deckWorld(ship, station(ship, true)));
    p.vel.copy(velocityAt(ship, p.pos));
    return;
  }
  const move = new Vector3(x, 0, z).clampLength(0, 1);
  if (p.grounded) {
    // Accelerate relative to the surface. A directional jump gets an immediate push.
    const target = move.multiplyScalar(4.5);
    if (jump && target.lengthSq() > 0) p.run.copy(target);
    else p.run.add(target.sub(p.run).clampLength(0, DT * 38));
    if (p.onIsland) p.vel.copy(p.run);
    else {
      // Follow the same point on a rotating deck, retaining its velocity on takeoff.
      const carried = deckWorld(ship, deckPoint);
      p.vel.subVectors(carried, p.pos).divideScalar(DT).add(p.run);
    }
    if (jump) {
      p.vel.y += 7.5;
      p.grounded = false;
    }
  } else {
    if (p.rope) {
      // Pump across the tether, without pushing outward against a taut line.
      const radial = p.pos.clone().addScaledVector(up, chest).sub(anchor(ship, p.rope.index));
      if (radial.length() >= p.rope.length - 0.04) move.projectOnPlane(radial.normalize());
      p.vel.addScaledVector(move, DT * 14);
    } else {
      // Limit steering acceleration without removing inherited swing or ship speed.
      const along = p.vel.dot(move);
      p.vel.addScaledVector(move, DT * Math.min(5.5, Math.max(0, 10 - along) * 3));
    }
    p.vel.x *= 1 - DT * 0.06;
    p.vel.z *= 1 - DT * 0.06;
    if (jump && p.airJump && !p.rope) {
      p.vel.y = 7.5;
      p.airJump = false;
    }
  }
  const gravity = p.vel.y < -5 && !p.rope ? 22 : 16;
  p.vel.y = Math.max(-24, p.vel.y - gravity * DT);
  const airborne = !p.grounded;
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
  const local = deckLocal(ship, p.pos);
  const onDeck = p.grounded && !p.onIsland;
  passengerContact(ship, p, deckPoint, local, onDeck);
  const height = deckHeight(ship.parts, deckPoint, local, ship.bank, onDeck);
  p.grounded = height !== null;
  if (p.grounded) {
    // Project vertically so gravity never slides a passenger across the tilted deck.
    p.pos.y -= (local.y - height) / Math.cos(ship.bank);
    p.vel.y = velocityAt(ship, p.pos).y;
  }
  const floor = groundAt(p.pos.x, p.pos.z);
  const walking = p.onIsland && !jump;
  p.onIsland =
    floor !== null && (walking || (previousY >= (previousFloor ?? floor) && p.pos.y <= floor));
  if (p.onIsland) {
    p.pos.y = floor;
    p.vel.y = 0;
    p.grounded = true;
  }
  // A climb into an island from below stops at the underside; the head cannot pass it.
  if (!p.grounded) {
    const ceiling = ceilingAt(p.pos.x, p.pos.z);
    if (ceiling !== null && p.pos.y + HEAD > ceiling && previousY + HEAD <= ceiling) {
      p.pos.y = ceiling - HEAD;
      p.vel.y = Math.min(p.vel.y, 0);
    }
  }
  if (airborne && p.grounded) {
    p.run.copy(p.vel);
    if (!p.onIsland) p.run.sub(velocityAt(ship, p.pos));
    p.run.y = 0;
    p.run.clampLength(0, 7);
  }
  if (local.y < -30) {
    p.pos.copy(deckWorld(ship, station(ship, false)));
    p.vel.copy(ship.vel);
    p.run.setScalar(0);
    p.rope = null;
    p.grounded = true;
  }
  if (p.grounded) p.airJump = true;
}
