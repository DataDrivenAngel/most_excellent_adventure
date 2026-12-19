// Pure math for the windsock / telltale indicator. No DOM and no three.js, so
// `node --test` can cover it. wind.js feeds the returned pose straight into the
// mesh: `angle` turns the sock about the mast and `stretch` scales its length.
//
// The game sets a steady ambient ship.wind on start and reset, so the sock is
// live in play.
import { apparentWindAt } from "./aero.js";

// A limp sock at zero wind, and the longest it is allowed to stretch.
export const REST_STRETCH = 1;
export const MAX_STRETCH = 3;
// How much one unit of wind magnitude lengthens the sock before the clamp.
const STRETCH_GAIN = 0.25;

// Downwind pose for a wind vector. `angle` (radians) is the heading the wind
// blows toward in the horizontal plane, atan2(z, x); zero or absent wind gives
// angle 0. `stretch` grows from REST_STRETCH with the horizontal magnitude and is
// clamped to MAX_STRETCH. The vertical component is ignored: the sock swings flat.
export function windsockPose(wind) {
  const x = wind?.x ?? 0;
  const z = wind?.z ?? 0;
  const magnitude = Math.hypot(x, z);
  return {
    angle: Math.atan2(z, x),
    stretch: Math.min(MAX_STRETCH, REST_STRETCH + magnitude * STRETCH_GAIN),
  };
}

// Where the sock hangs, in ship-local metres (+X bow, +Y up, +Z starboard): on
// the starter's mast, which stands on the ship's origin.
export const SOCK_MOUNT = Object.freeze({ x: 0, y: 6.5, z: 0 });

// The pose of the windsock on the mast of `ship`, the sim's ship state read as
// plain numbers (wind, vel, yaw, turn). The sock shows the apparent wind at its
// mount, so it goes limp running at wind speed. On a beat the apparent wind
// draws forward, so the sock streams further aft.
// The angle is in the ship's frame, 0 toward the bow and +PI/2 to starboard,
// because the sock hangs inside the turning boat. A non-finite state gives the
// limp rest pose. The hull's bank and roll rate are left out: the sock swings flat.
export function mastWindsockPose(ship, mount = SOCK_MOUNT) {
  const { yaw } = ship;
  if (!Number.isFinite(yaw)) return { angle: 0, stretch: REST_STRETCH };
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  // The sim maps ship-local to world by turning yaw about +Y.
  const offset = { x: mount.x * cos + mount.z * sin, z: -mount.x * sin + mount.z * cos };
  const air = apparentWindAt(ship.wind, ship.vel, ship.turn, offset);
  // No air (still, or a corrupt state) is the rest pose. Turning a zero vector
  // can give -0, and atan2(0, -0) is PI, which would point the limp sock aft.
  if (air.x === 0 && air.z === 0) return { angle: 0, stretch: REST_STRETCH };
  // Back into the ship's frame, the inverse turn.
  return windsockPose({ x: air.x * cos - air.z * sin, z: air.x * sin + air.z * cos });
}
