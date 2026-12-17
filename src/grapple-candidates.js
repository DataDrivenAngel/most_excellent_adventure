// Grapple ring candidates, measured from the camera and the player. Headless:
// three.js math only, no DOM, renderer or wall clock, so it runs under
// `node --test`. game.js and the dev playground pass in the live state, a camera
// and the world-space movement input, then hand the records to targeting.js.

import { Vector3 } from "../vendor/three.core.min.js";
import { anchor, chest, hooks } from "./sim.js";

// One record per spar ring: { id, align, inputDir, distance, visible, screen }.
// `screen` is the ring in normalized device coordinates, for the HUD markers.
export function grappleCandidates(state, camera, input = { x: 0, z: 0 }) {
  const { ship, player } = state;
  const direction = camera.getWorldDirection(new Vector3());
  const eye = player.pos.clone();
  eye.y += chest;
  const inputLen = Math.hypot(input.x, input.z);
  const candidates = [];
  for (let i = 0; i < hooks.length; i++) {
    const world = anchor(ship, i);
    const align = world.clone().sub(camera.position).normalize().dot(direction);
    const projected = world.project(camera);
    const visible =
      !state.piloting &&
      Math.abs(projected.z) <= 1 &&
      Math.abs(projected.x) <= 1 &&
      Math.abs(projected.y) <= 1;
    // How well the stick points at the ring, flat on the ground plane.
    const flat = Math.hypot(world.x - eye.x, world.z - eye.z);
    const inputDir =
      inputLen > 0 && flat > 0
        ? ((world.x - eye.x) * input.x + (world.z - eye.z) * input.z) / (flat * inputLen)
        : 0;
    candidates.push({
      id: i,
      align,
      inputDir,
      distance: world.distanceTo(eye),
      visible,
      screen: { x: projected.x, y: projected.y },
    });
  }
  return candidates;
}
