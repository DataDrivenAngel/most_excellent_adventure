// The navigation buoy the helm readout measures speed made good (VMG) toward,
// and the parts that draw it. Pure and headless: plain numbers out, no scene
// objects, so the drawn mark and the measured point come from one place.
//
// Each part is { kind, shape, radius, height, y, color }: shape "cylinder"
// (upright) or "sphere" (height is the diameter), y the centre height (m)
// above BUOY, color a 0xRRGGBB number.
//
// Not in this module: the buoy has no collider (the ship sails through it),
// no sim state and no work in step. There is one fixed buoy; the player
// cannot select another.

// Where the buoy floats (world m). The helm VMG readout and the playtest guide
// use it.
export const BUOY = Object.freeze({ x: 1, y: 0, z: -30 });

// Radius (m) of the float body, a little wider than the old 0.8 m cone's middle.
const BODY_RADIUS = 0.6;
// Height (m) of each of the three body bands; the body is centred on BUOY.
const BAND_HEIGHT = 0.4;
// Radius (m) of the staff on top of the body.
const STAFF_RADIUS = 0.05;
// Length (m) of the staff, so the top mark rides above the helmsman's eye.
const STAFF_LENGTH = 1.2;
// Radius (m) of the ball top mark on the staff head.
const MARK_RADIUS = 0.22;
// Radius (m) of the line from the top mark to the balloon.
const LINE_RADIUS = 0.02;
// Length (m) of that line.
const LINE_LENGTH = 0.5;
// Radius (m) of the balloon that holds the buoy up in open sky.
const BALLOON_RADIUS = 0.55;

// The old cone's orange-red, so "the red buoy" stays true.
const RED = 0xff5522;
// Off-white for the middle band.
const WHITE = 0xf2efe6;
// Dark iron for the staff.
const IRON = 0x3b3f45;
// The grapple cord colour in game.js.
const CORD = 0xffc764;
// Pale gold balloon, apart from the red top mark against the sky.
const BALLOON = 0xffe08a;

const cylinder = (kind, radius, height, base, color) => ({
  kind,
  shape: "cylinder",
  radius,
  height,
  y: base + height / 2,
  color,
});
const sphere = (kind, radius, base, color) => ({
  kind,
  shape: "sphere",
  radius,
  height: 2 * radius,
  y: base + radius,
  color,
});

// Bottom to top: red, white and red bands, the staff, the top mark, the line
// and the balloon. Each part starts where the one below it ends.
export function buoyParts() {
  const parts = [];
  let base = -1.5 * BAND_HEIGHT;
  for (const color of [RED, WHITE, RED]) {
    parts.push(cylinder("band", BODY_RADIUS, BAND_HEIGHT, base, color));
    base += BAND_HEIGHT;
  }
  parts.push(cylinder("staff", STAFF_RADIUS, STAFF_LENGTH, base, IRON));
  base += STAFF_LENGTH;
  parts.push(sphere("topMark", MARK_RADIUS, base, RED));
  base += 2 * MARK_RADIUS;
  parts.push(cylinder("line", LINE_RADIUS, LINE_LENGTH, base, CORD));
  base += LINE_LENGTH;
  parts.push(sphere("balloon", BALLOON_RADIUS, base, BALLOON));
  return parts;
}
