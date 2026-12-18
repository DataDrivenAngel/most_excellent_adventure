// Pure math for the windsock / telltale indicator. No DOM and no three.js, so
// `node --test` can cover it. wind.js feeds the returned pose straight into the
// mesh: `angle` turns the sock about the mast and `stretch` scales its length.
//
// shortcut: the windsock only shows motion once something sets a non-zero
// ship.wind. The steady ambient wind arrives in the other Round-6 slice, so until
// then every frame resolves to the rest pose below; upgrade is nothing to do here.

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

// The pose of the windsock on the mast of `ship`, the sim's ship state, read
// as plain numbers.
export function mastWindsockPose(ship) {
  return windsockPose(ship.wind);
}
