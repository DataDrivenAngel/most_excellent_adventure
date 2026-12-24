import { Ray, Sphere, Vector3 } from "../../vendor/three.core.min.js";
import { liveColliders, solids } from "../contact.js";
import { lineOfSight, sightEye } from "../grapple-candidates.js";
import { custom, moduleOf, supported } from "../hull.js";
import { repairPart } from "../parts.js";
import {
  anchor,
  atDock,
  attach,
  chest,
  climbLadder,
  deckLocal,
  deckWorld,
  grabLedge,
  grappleTarget,
  install,
  moor,
  reefSail,
  respawn,
  sanitizeCommand,
  setAltitudeTarget,
  toggleHelm,
  trimSail,
  unmoor,
  velocityAt,
} from "../sim.js";
import { assignPilot, view } from "../world.js";

export function readInput(sample) {
  if (!Number.isSafeInteger(sample?.seq) || sample.seq < 1) return null;
  const axes = ["x", "z", "reel", "steer", "thrust", "lift", "yaw"];
  if (!axes.every((k) => Number.isFinite(sample[k] ?? 0))) return null;
  const input = sanitizeCommand(sample);
  const scale = Math.max(1, Math.hypot(input.x, input.z));
  input.x /= scale;
  input.z /= scale;
  return { ...input, seq: sample.seq, generation: sample.generation, yaw: sample.yaw ?? 0 };
}

// Reconstruct the hit on authoritative geometry. No point from the wire
// is ever passed to attach().
function rayTarget(ship, origin, direction, terrain) {
  if (!Array.isArray(direction) || direction.length !== 3 || !direction.every(Number.isFinite))
    return;
  const aim = new Vector3(...direction);
  if (Math.abs(aim.length() - 1) > 0.01) return;
  const ray = new Ray(origin, aim.normalize());
  const hit = new Vector3();
  let best = 24,
    result;
  function nearer(point) {
    if (!point) return false;
    const d = origin.distanceTo(point);
    if (d >= best) return false;
    best = d;
    return true;
  }
  if (terrain) {
    for (const { faces } of solids)
      for (const { triangle: t } of faces)
        if (nearer(ray.intersectTriangle(t.a, t.b, t.c, false, hit)))
          result = { fixed: hit.clone() };
  } else {
    for (const { local, r, part } of liveColliders(ship)) {
      const ball = new Sphere(deckWorld(ship, local), r);
      if (!nearer(ray.intersectSphere(ball, hit))) continue;
      const offset = deckLocal(ship, hit);
      if (ship.parts[part].x !== undefined) offset.sub(ship.parts[part]);
      result = { local: offset, part };
    }
  }
  return result;
}

function grapple(world, p, a) {
  const ship = world.ships.get(a.target);
  if (!ship || a.revision !== ship.revision || world.ships.get(p.frame).pilot === p.id)
    return false;
  const origin = p.pos.clone();
  origin.y += chest;
  const target = Number.isInteger(a.ring)
    ? grappleTarget(ship, a.ring)
    : rayTarget(ship, origin, a.direction, a.terrain);
  if (target == null) return false;
  const point = anchor(ship, target);
  for (const other of world.ships.values())
    if (!lineOfSight(other, sightEye(p), point)) return false;
  const old = p.rope;
  const originShip = world.ships.get(p.frame);
  const switching = p.grounded && !p.onIsland && ship !== originShip;
  const takeoff = switching ? velocityAt(originShip, p.pos).sub(velocityAt(ship, p.pos)) : null;
  attach({ ship, player: p, piloting: false }, target);
  if (old === p.rope) return false;
  if (takeoff) p.vel.add(takeoff);
  p.frame = ship.id;
  return true;
}

function helm(state, take) {
  const { ship, player } = state;
  if (ship.id !== player.crew || state.piloting === take) return false;
  if (take && (ship.pilot !== null || (custom(ship.parts) && !moduleOf(ship.parts, "helm"))))
    return false;
  toggleHelm(state);
  if (state.piloting !== take) return false;
  assignPilot(ship, take ? player.id : null);
  return true;
}

function refit(world, state, a) {
  const { ship, player } = state;
  if (!a.validated || ship.editor !== player.id || !atDock(ship) || a.revision !== ship.revision)
    return false;
  const parts = a.validated;
  for (const p of world.players.values()) {
    if (p.frame !== ship.id || p === player || p.onIsland) continue;
    const feet = deckLocal(ship, p.pos);
    if (p.climb || (p.grounded && !supported(parts, feet.x, feet.z, Math.round(feet.y))))
      return false;
  }
  for (const [id, part] of Object.entries(parts)) {
    const before = ship.parts[id];
    if (before && before.type === part.type && !a.repair) part.health = before.health;
  }
  const { power, fuel } = ship;
  install(state, parts, a.replace === true);
  ship.power = Math.min(power, ship.maxPower);
  ship.fuel = Math.min(fuel, ship.maxFuel);
  ship.editor = null;
  for (const p of world.players.values()) {
    if (p.frame === ship.id && p.rope && !p.rope.index?.fixed) p.rope = null;
  }
  if (a.take && !state.piloting) helm(state, true);
  return true;
}

function shipAction(world, state, a) {
  const { ship, player } = state;
  if (player.crew !== ship.id || a.ship !== ship.id) return false;
  if (
    a.generation !== undefined &&
    a.generation !== ship.generation &&
    ["take", "release"].includes(a.kind)
  )
    return false;
  switch (a.kind) {
    case "take":
      return helm(state, true);
    case "release":
      return helm(state, false);
    case "edit":
      if (!atDock(ship) || (ship.editor && ship.editor !== player.id)) return false;
      ship.editor = player.id;
      return true;
    case "cancel":
      if (ship.editor === player.id) ship.editor = null;
      return true;
    case "build":
      return refit(world, state, a);
    case "repair":
      if (!atDock(ship) || typeof a.part !== "string" || !Object.hasOwn(ship.parts, a.part))
        return false;
      repairPart(ship.parts, a.part);
      return true;
  }
  if (!state.piloting || a.generation !== ship.generation) return false;
  switch (a.kind) {
    case "moor":
      return !ship.moored && moor(state);
    case "cast":
      if (!ship.moored) return false;
      unmoor(state);
      break;
    case "trim":
      trimSail(state, a.up ? 0.1 : -0.1);
      break;
    case "reef":
      reefSail(state);
      break;
    case "height":
      setAltitudeTarget(state, a.value);
      break;
    default:
      return false;
  }
  return true;
}

export function act(world, p, a) {
  const state = view(world, p);
  switch (a.kind) {
    case "recover": {
      if (state.piloting) assignPilot(state.ship, null);
      p.frame = p.crew;
      p.climb = null;
      p.onIsland = false;
      respawn(view(world, p));
      return true;
    }
    case "hook":
      return grapple(world, p, a);
    case "drop":
      p.rope = null;
      return true;
    case "climb":
      climbLadder(state);
      if (!p.climb) grabLedge(state);
      return !!p.climb;
    default:
      return shipAction(world, state, a);
  }
}
