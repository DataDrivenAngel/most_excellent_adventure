// Draws the dock posts, their lanterns, the berth rings and the mooring rope. A
// read-only consumer of state, like debris-view.js: every mesh is built once and
// update(state) only moves and shows or hides them. The rope's sag is cosmetic
// and derived from its length, never stored.
//
// Not in this view: the post and ring have no collider (nothing hits them), and
// there is no pier or planking over open air, which the player would fall
// through. See mooring-layout.js.
import * as T from "../vendor/three.module.min.js";
import { dockPost, mooringLine, POST_FOOT, POST_HEIGHT } from "./mooring-layout.js";
import { docks } from "./terrain.js";

// Colours already in use: oak from blocks.js, brass from blocks.js, and the
// grapple cord in game.js.
const OAK = 0x814328;
const BRASS = 0xffbd58;
const CORD = 0xffc764;
const ROPE_SEGMENTS = 10;
// Midpoint drop of the rope as a fraction of its length.
const SAG_PER_METRE = 0.06;

export function ropeSag(length) {
  return length * SAG_PER_METRE;
}

// Point t in [0, 1] along the rope, written into out so a frame allocates nothing.
export function ropePoint(line, t, out) {
  const { from, to } = line;
  out.x = from.x + (to.x - from.x) * t;
  out.y = from.y + (to.y - from.y) * t - 4 * t * (1 - t) * ropeSag(line.length);
  out.z = from.z + (to.z - from.z) * t;
  return out;
}

export function makeMooringView(scene) {
  const group = new T.Group();
  scene.add(group);
  const wood = new T.MeshStandardMaterial({ color: OAK });
  // Unlit and outside the fog, so the lantern reads from a distance.
  const glow = new T.MeshBasicMaterial({ color: BRASS, fog: false });
  const cord = new T.MeshLambertMaterial({ color: CORD });
  const pole = new T.CylinderGeometry(0.12, POST_FOOT, POST_HEIGHT, 8);
  const lamp = new T.BoxGeometry(0.3, 0.3, 0.3);
  const posts = [];
  const rings = [];
  for (const [i, dock] of docks.entries()) {
    const at = dockPost(i);
    if (at) {
      const post = new T.Group();
      post.position.set(at.x, at.y, at.z);
      const body = new T.Mesh(pole, wood);
      body.position.y = POST_HEIGHT / 2;
      body.castShadow = true;
      const lantern = new T.Mesh(lamp, glow);
      lantern.position.y = POST_HEIGHT + 0.2;
      post.add(body, lantern);
      group.add(post);
      posts.push(post);
    }
    const ring = new T.Mesh(
      new T.TorusGeometry(dock.r, 0.05, 6, 64),
      new T.MeshBasicMaterial({ color: CORD, transparent: true, opacity: 0.75 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(dock.x, dock.y, dock.z);
    group.add(ring);
    rings.push(ring);
  }
  const rope = new T.InstancedMesh(new T.CylinderGeometry(0.03, 0.03, 1, 6), cord, ROPE_SEGMENTS);
  rope.frustumCulled = false;
  rope.visible = false;
  group.add(rope);
  const segment = new T.Object3D();
  const up = new T.Vector3(0, 1, 0);
  const start = new T.Vector3();
  const end = new T.Vector3();
  const point = { x: 0, y: 0, z: 0 };
  return {
    group,
    posts,
    rings,
    rope,
    update(state) {
      const free = !state.ship.moored;
      for (const ring of rings) ring.visible = free;
      const line = free ? null : mooringLine(state);
      rope.visible = !!line;
      if (!line) return;
      start.set(line.from.x, line.from.y, line.from.z);
      for (let i = 0; i < ROPE_SEGMENTS; i++) {
        ropePoint(line, (i + 1) / ROPE_SEGMENTS, point);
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
