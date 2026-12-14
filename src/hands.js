import { Model } from "./shapes.js";

const glove = 0xc86427,
  leather = 0x713522,
  gold = 0xffb52c,
  navy = 0x153653;
function mitten(side) {
  const m = new Model();
  const elbow = [side * 0.14, -0.2, 0.38],
    wrist = [side * 0.04, -0.04, 0.09];
  m.rod(0x15849a, elbow, wrist, 0.13, 0.091);
  m.rod(navy, [side * 0.1, -0.09, 0.16], wrist, 0.116, 0.102);
  m.rod(gold, [side * 0.065, -0.06, 0.125], wrist, 0.108, 0.106);
  m.box(leather, [0, 0, 0], [0.177, 0.138, 0.174]);
  for (let i = 0; i < 4; i++) {
    const h = 0.09 - Math.abs(i - 1) * 0.012;
    const x = (i - 1.5) * side * 0.047;
    m.box(i % 2 ? 0xee8c34 : 0xe47d2e, [x, h - 0.067, -0.059], [0.046, 0.128, 0.105]);
    m.box(glove, [x, h - 0.015, 0.008], [0.045, 0.053, 0.06]);
  }
  m.rock(0xf6963d, [-side * 0.092, 0.024, -0.015], [0.043, 0.072, 0.068]);
  if (side > 0) {
    // Brass winch strapped across the back of the glove.
    const axle = (color, x, x2, r) => m.rod(color, [x, 0.109, 0.079], [x2, 0.109, 0.079], r, r, 12);
    m.box(navy, [0, 0.066, 0.076], [0.19, 0.045, 0.107]);
    axle(navy, -0.13, 0.13, 0.034);
    for (let i = -3; i <= 3; i++)
      axle(i % 2 ? 0xffefb0 : 0xe39441, i * 0.02 - 0.01, i * 0.02 + 0.01, 0.064);
    for (const s of [-1, 1]) {
      axle(gold, s * 0.07, s * 0.091, 0.088);
      axle(navy, s * 0.091, s * 0.1, 0.064);
      axle(0x4ae2db, s * 0.1, s * 0.11, 0.045);
    }
  }
  const mesh = m.mesh();
  mesh.castShadow = mesh.receiveShadow = false;
  return mesh;
}

export function makeHands(parent, camera) {
  const left = mitten(-1),
    right = mitten(1);
  parent.add(left, right);
  return (state) => {
    const { time, player, ship, piloting } = state;
    const stride =
      player.grounded && !piloting
        ? Math.min(
            1,
            (player.onIsland ? player.vel.length() : player.vel.distanceTo(ship.vel)) / 4.5,
          )
        : 0;
    const reach = player.rope ? 1 : 0;
    const width = Math.min(1, camera.aspect / 1.45);
    const bob = 0.009 * Math.sin(time * 2.7) + stride * 0.032 * Math.sin(time * 11);
    for (const [hand, s] of [
      [left, -1],
      [right, 1],
    ]) {
      const pull = s > 0 ? reach : 0;
      const steer = piloting ? ship.turn : 0;
      const x = s * (0.394 - pull * 0.14 - (piloting ? 0.22 : 0));
      const y = -0.279 + pull * 0.16 + (piloting ? 0.04 : 0) + s * (bob - steer * 0.045);
      hand.position.set(x * width, y, -0.54 - pull * 0.14);
      hand.scale.setScalar(Math.max(0.47, width * 0.8));
      hand.rotation.set(
        0.45 + pull * 0.2 + s * bob,
        s * 0.08,
        s * (-0.16 + 0.13 * stride * Math.cos(time * 11)),
      );
    }
    return right;
  };
}
