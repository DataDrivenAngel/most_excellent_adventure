// Draws the dock posts, their lanterns, the berth circles, the shore stake and
// the mooring rope. A read-only consumer of state, like debris-view.js: every
// mesh is built once and update(state) only moves and shows or hides them. The
// rope's points come from mooring-layout.js and are never stored.
//
// Not in this view: the post, stake and berth circle have no collider (nothing
// hits them), and there is no pier or planking over open air, which the player
// would fall through. See mooring-layout.js.
import * as T from "../vendor/three.module.min.js";
import {
  dockPost,
  mooringLine,
  POST_FOOT,
  POST_HEIGHT,
  ROPE_SEGMENTS,
  ropePoints,
  STAKE_HEIGHT,
} from "./mooring-layout.js";
import { docks } from "./terrain.js";

// Colours already in use: oak from blocks.js, brass from blocks.js, and the
// grapple cord in game.js.
const OAK = 0x814328;
const BRASS = 0xffbd58;
const CORD = 0xffc764;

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
  const postPoints = docks.map((_, i) => dockPost(i));
  for (const [i, dock] of docks.entries()) {
    const at = postPoints[i];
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
  // Its origin at the foot, so it stands where the layout puts the foot.
  const stake = new T.Mesh(
    new T.CylinderGeometry(0.1, POST_FOOT, STAKE_HEIGHT, 8).translate(0, STAKE_HEIGHT / 2, 0),
    wood,
  );
  stake.castShadow = true;
  stake.visible = false;
  group.add(stake);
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
    posts,
    rings,
    stake,
    rope,
    update(state) {
      const free = !state.ship.moored;
      for (const ring of rings) ring.visible = free;
      const line = free ? null : mooringLine(state, postPoints);
      rope.visible = !!line;
      stake.visible = !!line?.stake;
      if (line?.stake) stake.position.set(line.stake.x, line.stake.y, line.stake.z);
      if (!line) return;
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
