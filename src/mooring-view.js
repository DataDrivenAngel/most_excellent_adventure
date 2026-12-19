// Draws each dock's lamp, the berth circles, the mooring rope and the anchor
// at its end. A read-only consumer of state, like debris-view.js: every mesh
// is built once and update(state) only moves and shows or hides them. The
// rope's points come from mooring-layout.js and are never stored.
//
// Not in this view: the lamp, the anchor and the berth circle have no collider
// (nothing hits them), the anchor is not animated (it lies where the rope ends
// while moored), and there is no pier or planking over open air, which the
// player would fall through. See mooring-layout.js.
import * as T from "../vendor/three.module.min.js";
import {
  ANCHOR_LIFT,
  ANCHOR_SHANK,
  anchorPose,
  dockPost,
  mooringLine,
  ROPE_SEGMENTS,
  ropePoints,
} from "./mooring-layout.js";
import { docks, groundAt } from "./terrain.js";

// Colours already in use: brass from blocks.js, the grapple cord in game.js,
// and the dark trim of the starter hull in ship.js for the anchor's iron.
const BRASS = 0xffbd58;
const CORD = 0xffc764;
const IRON = 0x402732;
// The lamp's edge (m), a cube.
const LAMP_SIZE = 0.3;
// The anchor (m): a shank (ANCHOR_SHANK long) lying on the ground, its ring
// end where the rope ends and its crown away from the hull, with a stock
// across the ring end and two flukes (a half ring) across the crown.
const STOCK_LENGTH = 0.36;
const FLUKE_SPAN = 0.4;

// The lamp's base: the old post's foot, or lower where the ground under one of
// the cube's bottom corners (which reach past the foot's edge) is lower, so no
// corner floats.
function lampBase(foot) {
  let base = foot.y;
  for (const dx of [-1, 1])
    for (const dz of [-1, 1]) {
      const ground = groundAt(foot.x + (dx * LAMP_SIZE) / 2, foot.z + (dz * LAMP_SIZE) / 2);
      if (ground !== null) base = Math.min(base, ground);
    }
  return base;
}

// Unlit and outside the fog, so a dock reads from a distance. A default the
// owner can drop: remove this function, lampBase and the call.
function makeLamps(group) {
  const glow = new T.MeshBasicMaterial({ color: BRASS, fog: false });
  const box = new T.BoxGeometry(LAMP_SIZE, LAMP_SIZE, LAMP_SIZE);
  const lamps = [];
  for (const [i] of docks.entries()) {
    const foot = dockPost(i);
    if (!foot) continue;
    const lamp = new T.Mesh(box, glow);
    lamp.position.set(foot.x, lampBase(foot) + LAMP_SIZE / 2, foot.z);
    group.add(lamp);
    lamps.push(lamp);
  }
  return lamps;
}

// Built along +x from its origin, the ring end, lying on its side.
function makeAnchor() {
  const iron = new T.MeshStandardMaterial({ color: IRON });
  const anchor = new T.Group();
  const shank = new T.Mesh(new T.CylinderGeometry(ANCHOR_LIFT, ANCHOR_LIFT, ANCHOR_SHANK, 8), iron);
  shank.rotation.z = Math.PI / 2;
  shank.position.x = ANCHOR_SHANK / 2;
  const stock = new T.Mesh(new T.CylinderGeometry(0.025, 0.025, STOCK_LENGTH, 6), iron);
  stock.rotation.x = Math.PI / 2;
  const flukes = new T.Mesh(new T.TorusGeometry(FLUKE_SPAN / 2, 0.03, 6, 12, Math.PI), iron);
  flukes.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
  flukes.position.x = ANCHOR_SHANK - FLUKE_SPAN / 2;
  for (const part of [shank, stock, flukes]) part.castShadow = true;
  anchor.add(shank, stock, flukes);
  anchor.visible = false;
  return anchor;
}

export function makeMooringView(scene) {
  const group = new T.Group();
  scene.add(group);
  const cord = new T.MeshLambertMaterial({ color: CORD });
  const lamps = makeLamps(group);
  const rings = [];
  for (const dock of docks) {
    const ring = new T.Mesh(
      new T.TorusGeometry(dock.r, 0.05, 6, 64),
      new T.MeshBasicMaterial({ color: CORD, transparent: true, opacity: 0.75 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(dock.x, dock.y, dock.z);
    group.add(ring);
    rings.push(ring);
  }
  const anchor = makeAnchor();
  group.add(anchor);
  const rope = new T.InstancedMesh(new T.CylinderGeometry(0.03, 0.03, 1, 6), cord, ROPE_SEGMENTS);
  rope.frustumCulled = false;
  rope.visible = false;
  group.add(rope);
  const segment = new T.Object3D();
  const up = new T.Vector3(0, 1, 0);
  const start = new T.Vector3();
  const end = new T.Vector3();
  const points = [];
  return {
    group,
    lamps,
    rings,
    anchor,
    rope,
    update(state) {
      const free = !state.ship.moored;
      for (const ring of rings) ring.visible = free;
      const line = free ? null : mooringLine(state);
      rope.visible = !!line;
      anchor.visible = !!line;
      if (!line) return;
      anchor.position.set(line.to.x, line.to.y, line.to.z);
      // Euler XYZ with no x turn: pitched about the shank's cross axis, then
      // turned so the crown points away from the hull.
      const pose = anchorPose(line);
      anchor.rotation.set(0, pose.yaw, pose.pitch);
      ropePoints(line, points);
      start.set(points[0].x, points[0].y, points[0].z);
      for (let i = 0; i < ROPE_SEGMENTS; i++) {
        const point = points[i + 1];
        end.set(point.x, point.y, point.z);
        segment.position.lerpVectors(start, end, 0.5);
        segment.scale.y = start.distanceTo(end) + 0.002;
        segment.quaternion.setFromUnitVectors(up, end.sub(start).normalize());
        segment.updateMatrix();
        rope.setMatrixAt(i, segment.matrix);
        start.set(point.x, point.y, point.z);
      }
      rope.instanceMatrix.needsUpdate = true;
    },
  };
}
