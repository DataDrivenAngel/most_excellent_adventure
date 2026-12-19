// Grapple ring candidates, measured from the camera and the player. Headless:
// three.js math only, no DOM, renderer or wall clock, so it runs under
// `node --test`. game.js and the dev playground pass in the live state, a camera
// and the world-space movement input, then hand the records to targeting.js.

import { Box3, Line3, Ray, Vector3 } from "../vendor/three.core.min.js";
import { buildColliders, solids } from "./contact.js";
import { anchor, chest, deckLocal, grappleTarget, hooks } from "./sim.js";
import { MAX_RANGE } from "./targeting.js";

// A ring hangs from its own yard: at a custom yard tip it sits inside the yard's
// collider sphere. The hull test skips any sphere that contains the ring, which
// is what keeps a ring from being hidden by its own mount. Ignoring the last
// END_CAP metres of the sight line is an extra margin for a sphere the ring sits
// just outside.
const END_CAP = 0.4;

// Height of the character's eyes above the feet, where game.js puts the
// first-person camera. Sight is judged from here; reach from the chest, where
// the rope leaves the player and where attach measures it. From the chest, the
// helm's collider would hide a custom hull's rings from the helm station.
const EYE_HEIGHT = 1.62;

function grappleEye(player) {
  return new Vector3(player.pos.x, player.pos.y + chest, player.pos.z);
}

// The character's eye point, the start of every sight line.
export function sightEye(player) {
  return new Vector3(player.pos.x, player.pos.y + EYE_HEIGHT, player.pos.z);
}

// True when the segment from `from` to `to` crosses an island face. Uses the
// same faces the ship collides with; the renderer draws those faces too.
function islandBetween(from, to) {
  const length = from.distanceTo(to);
  if (!length) return false;
  const sight = new Ray(from.clone(), to.clone().sub(from).divideScalar(length));
  const span = new Box3().setFromPoints([from, to]);
  const hit = new Vector3();
  for (const { bounds, faces } of solids) {
    if (!bounds.intersectsBox(span)) continue;
    for (const { triangle, box } of faces) {
      if (!box.intersectsBox(span)) continue;
      const crossed = sight.intersectTriangle(triangle.a, triangle.b, triangle.c, false, hit);
      if (crossed && crossed.distanceTo(from) <= length) return true;
    }
  }
  return false;
}

// True when the segment crosses one of the ship's collider spheres, the same
// spheres contact.js collides with islands. The last END_CAP metres before `to`
// are ignored, and so is any sphere that contains either end: a collider the
// player stands in cannot hide what lies outside it, and a ring's own mount
// cannot hide the ring.
function hullBetween(ship, from, to, colliders) {
  const start = deckLocal(ship, from);
  const end = deckLocal(ship, to);
  const length = start.distanceTo(end);
  if (length <= END_CAP) return false;
  const segment = new Line3(start, start.clone().lerp(end, (length - END_CAP) / length));
  const nearest = new Vector3();
  for (const { part, local, r } of colliders) {
    if (ship.parts[part].type === "empty") continue;
    if (local.distanceTo(start) < r || local.distanceTo(end) < r) continue;
    if (segment.closestPointToPoint(local, true, nearest).distanceTo(local) < r) return true;
  }
  return false;
}

// True when nothing solid lies between two world points (Vector3s). Pass the
// ship's colliders (contact.js buildColliders) to share them across many calls.
export function lineOfSight(ship, from, to, colliders = buildColliders(ship)) {
  return !islandBetween(from, to) && !hullBetween(ship, from, to, colliders);
}

// Whether a held or selected grapple target may still be used. Adds the
// client-side rules to the sim's own boundary (grappleTarget and reach): a ring
// must be in sight, and a part target that recorded its part `type` goes stale
// when another type now fills that slot.
export function isTargetValid(state, target) {
  const { ship, player } = state;
  const resolved = grappleTarget(ship, target);
  if (resolved === null) return false;
  if (resolved.part !== undefined && target.type !== undefined) {
    if (ship.parts[resolved.part].type !== target.type) return false;
  }
  const point = anchor(ship, resolved);
  if (!(point.distanceTo(grappleEye(player)) <= MAX_RANGE)) return false;
  return typeof resolved !== "number" || lineOfSight(ship, sightEye(player), point);
}

// An input component clamped to [-1, 1]; 0 when not a finite number.
const unit = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(-1, v)) : 0);

// One record per spar ring, in ring order, for targeting.js and the HUD:
//   id       ring index
//   point    the ring in world space as plain { x, y, z }, or null with no mount
//   align    cos of the angle between the camera forward and the ring
//   inputDir cos of the angle between the world-space input and the direction
//            from the chest to the ring, flat on the ground plane; 0 with no input
//   distance metres from the chest to the ring (rope reach)
//   inView   inside the camera frustum
//   inSight  nothing solid between the character's eyes and the ring
//   visible  inView and inSight, and the player is not at the helm
//   screen   the ring in normalized device coordinates, or null with no mount
export function grappleCandidates(state, camera, input = { x: 0, z: 0 }) {
  const { ship, player } = state;
  const direction = camera.getWorldDirection(new Vector3());
  const eye = grappleEye(player);
  const sight = sightEye(player);
  const ix = unit(input?.x);
  const iz = unit(input?.z);
  const inputLen = Math.hypot(ix, iz);
  const colliders = buildColliders(ship);
  return hooks.map((_, id) => {
    const world = anchor(ship, id);
    if (!world) {
      return {
        id,
        point: null,
        align: -1,
        inputDir: 0,
        distance: Number.POSITIVE_INFINITY,
        inView: false,
        inSight: false,
        visible: false,
        screen: null,
      };
    }
    const align = world.clone().sub(camera.position).normalize().dot(direction);
    const ndc = world.clone().project(camera);
    const inView = Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1 && Math.abs(ndc.z) <= 1;
    const inSight = lineOfSight(ship, sight, world, colliders);
    const dx = world.x - eye.x;
    const dz = world.z - eye.z;
    const flat = Math.hypot(dx, dz);
    return {
      id,
      point: { x: world.x, y: world.y, z: world.z },
      align,
      inputDir: inputLen > 0 && flat > 0 ? (dx * ix + dz * iz) / (flat * inputLen) : 0,
      distance: world.distanceTo(eye),
      inView,
      inSight,
      visible: !state.piloting && inView && inSight,
      screen: { x: ndc.x, y: ndc.y },
    };
  });
}
