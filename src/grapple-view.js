// Draws the grapple cord and its hook. A read-only consumer of the rope, like
// mooring-view.js: the meshes are built once and update only moves, shows or
// hides them. A new rope fires the hook from the hand to the anchor on the
// sim's clock (grapple-shot.js); the sim ties the rope at once, so the pull
// starts before the hook is seen to land. A clock that runs back past the
// shot's start (a snapshot or a rollback) moves the start back with it, by the
// longest flight, so the rope stays landed and the same rope never fires again.
import * as T from "../vendor/three.module.min.js";
import { SAME_ANCHOR_METRES } from "./grapple-controls.js";
import { MAX_FLIGHT, settledRope, shotProgress, shotRope } from "./grapple-shot.js";
import { anchor } from "./sim.js";

// The grapple cord's colour, and the blue of the ladder rails in blocks.js,
// which reads as a dark fitting against the sky and the cord.
const CORD = 0xffc764;
const FITTING = 0x156677;
const CORD_SEGMENTS = 12;
const CORD_RADIUS = 0.014;
const SHANK_LENGTH = 0.3;
const SHANK_RADIUS = 0.02;
const PRONG_LENGTH = 0.12;
const PRONG_RADIUS = 0.012;
// Angle (rad) between each prong and the shank, and the prongs around it.
const PRONG_SPREAD = 0.6;
const PRONGS = 3;
// Where the hook leaves from: the end of the third-person arm, and the palm of
// the first-person glove, each in its own frame.
const ARM_HAND = new T.Vector3(0, -0.55, 0);
const GLOVE_HAND = new T.Vector3(0, 0.169, 0.079);

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const finite = (p) => Number.isFinite(p.x + p.y + p.z);

// Whether two rope targets name the same anchor: the rule grapple-controls.js
// uses to tell a switch from a release, so a switch always fires a new shot.
export function sameAnchor(a, b) {
  if (Number.isInteger(a) || Number.isInteger(b)) return a === b;
  if (!a || !b) return false;
  if (a.fixed && b.fixed) return gap(a.fixed, b.fixed) < SAME_ANCHOR_METRES;
  if (a.local && b.local && a.part === b.part) return gap(a.local, b.local) < SAME_ANCHOR_METRES;
  return false;
}

// The world point the rope is tied to this frame, or null with no rope.
export function ropeAnchor(ship, rope) {
  return rope ? anchor(ship, rope.index) : null;
}

// The hook's origin is its tip, with the shank and the prongs behind it along
// -y, so a hook turned onto its travel never reaches past the anchor.
function makeHook() {
  const hook = new T.Group();
  const metal = new T.MeshLambertMaterial({ color: FITTING });
  const shank = new T.Mesh(
    new T.CylinderGeometry(SHANK_RADIUS, SHANK_RADIUS, SHANK_LENGTH, 6),
    metal,
  );
  shank.position.y = -SHANK_LENGTH / 2;
  hook.add(shank);
  const prong = new T.CylinderGeometry(PRONG_RADIUS, PRONG_RADIUS, PRONG_LENGTH, 5);
  const up = new T.Vector3(0, 1, 0);
  for (let i = 0; i < PRONGS; i++) {
    const turn = (i * 2 * Math.PI) / PRONGS;
    const back = new T.Vector3(
      Math.sin(PRONG_SPREAD) * Math.cos(turn),
      -Math.cos(PRONG_SPREAD),
      Math.sin(PRONG_SPREAD) * Math.sin(turn),
    );
    const mesh = new T.Mesh(prong, metal);
    mesh.position.copy(back).multiplyScalar(PRONG_LENGTH / 2);
    mesh.quaternion.setFromUnitVectors(up, back);
    hook.add(mesh);
  }
  return hook;
}

export function makeGrappleView(scene) {
  const cord = new T.InstancedMesh(
    new T.CylinderGeometry(CORD_RADIUS, CORD_RADIUS, 1, 6),
    new T.MeshLambertMaterial({ color: CORD }),
    CORD_SEGMENTS,
  );
  cord.frustumCulled = false;
  cord.visible = false;
  const hook = makeHook();
  hook.visible = false;
  scene.add(cord, hook);
  const points = Array.from({ length: CORD_SEGMENTS + 1 }, () => ({ x: 0, y: 0, z: 0 }));
  const segment = new T.Object3D();
  const up = new T.Vector3(0, 1, 0);
  const start = new T.Vector3();
  const end = new T.Vector3();
  const dir = new T.Vector3();
  const launch = new T.Vector3();
  // The shot in flight or landed: the target it was fired at, the sim time it
  // was fired and the distance it had to fly then.
  let shot = null;

  // Hides without forgetting the shot, so a rope hidden for a while (the refit
  // preview) is still landed when it shows again.
  function hide() {
    cord.visible = false;
    hook.visible = false;
  }

  function drop() {
    hide();
    shot = null;
  }

  function drawCord() {
    start.set(points[0].x, points[0].y, points[0].z);
    for (let i = 0; i < CORD_SEGMENTS; i++) {
      const p = points[i + 1];
      end.set(p.x, p.y, p.z);
      dir.subVectors(end, start);
      segment.position.lerpVectors(start, end, 0.5);
      segment.scale.y = dir.length() + 0.002;
      segment.quaternion.setFromUnitVectors(up, dir.normalize());
      segment.updateMatrix();
      cord.setMatrixAt(i, segment.matrix);
      start.copy(end);
    }
    cord.instanceMatrix.needsUpdate = true;
  }

  function placeHook(tip, at, hand) {
    hook.position.set(tip.x, tip.y, tip.z);
    dir.set(at.x - hand.x, at.y - hand.y, at.z - hand.z).normalize();
    hook.quaternion.setFromUnitVectors(up, dir);
  }

  return {
    cord,
    hook,
    hide,
    // The launcher's world point this frame, in one reused vector: the arm's
    // hand when the camera is outside the body, else the glove.
    launcher(outside, arm, glove) {
      return outside
        ? arm.localToWorld(launch.copy(ARM_HAND))
        : glove.localToWorld(launch.copy(GLOVE_HAND));
    },
    // rope: state.player.rope or null; at: its anchor's world point this frame;
    // hand: the launcher's world point this frame; time: the sim's state.time.
    update(rope, at, hand, time) {
      if (!rope || !at) return drop();
      // A bad point for one frame draws nothing but keeps the shot.
      if (!finite(at) || !finite(hand)) return hide();
      if (!shot || !sameAnchor(shot.target, rope.index))
        shot = { target: rope.index, start: time, distance: gap(hand, at) };
      if (time < shot.start) shot.start = time - MAX_FLIGHT;
      const progress = shotProgress(time - shot.start, shot.distance);
      if (progress < 1) shotRope(hand, at, progress, points);
      else settledRope(at, hand, rope.length, points);
      drawCord();
      placeHook(progress < 1 ? points[CORD_SEGMENTS] : at, at, hand);
      cord.visible = true;
      hook.visible = true;
    },
  };
}
