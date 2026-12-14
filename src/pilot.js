import { Group } from "../vendor/three.module.min.js";
import { Model } from "./shapes.js";

export function makePilot(scene) {
  const body = new Model();
  const coat = 0x258487,
    leather = 0x542f32,
    brass = 0xffbc5f,
    scarf = 0xff5535;
  body.rod(coat, [0, 0.63, 0], [0, 1.29, 0], 0.24, 0.28);
  body.rod(leather, [0, 0.8, 0], [0, 0.9, 0], 0.26);
  body.rock(0xde9763, [0, 1.52, 0], [0.22, 0.24, 0.22]);
  body.rock(leather, [0, 1.61, 0.02], [0.255, 0.24, 0.25]);
  body.rod(brass, [0, 1.57, 0], [0, 1.62, 0], 0.26, 0.26, 12);
  body.rod(scarf, [0, 1.28, 0], [0, 1.41, 0], 0.295, 0.24);
  body.box(leather, [0, 1.06, 0.26], [0.39, 0.46, 0.19]);
  body.box(brass, [0, 1.13, 0.36], [0.42, 0.045, 0.025]);
  const root = new Group();

  scene.add(root);
  const limbs = [-1, 1].map((side) => {
    body.rock(brass, [side * 0.11, 1.56, -0.19], [0.12, 0.11, 0.09]);
    const sleeve = new Model(),
      boot = new Model();
    sleeve.rod(coat, [0, 0, 0], [0, -0.44, 0], 0.12, 0.085);
    sleeve.rod(brass, [0, -0.44, 0], [0, -0.49, 0], 0.1);
    sleeve.rock(leather, [0, -0.55, 0], [0.11, 0.14, 0.1]);
    boot.rod(0x252941, [0, 0, 0], [0, -0.46, 0], 0.13, 0.1);
    boot.rod(leather, [0, -0.38, 0], [0, -0.68, 0], 0.12, 0.105);
    boot.box(leather, [0, -0.68, -0.05], [0.21, 0.14, 0.34]);
    const arm = sleeve.mesh(),
      leg = boot.mesh();
    arm.position.set(side * 0.31, 1.23, 0);
    leg.position.set(side * 0.13, 0.75, 0);
    root.add(arm, leg);
    return { arm, leg, side };
  });
  root.add(body.mesh());
  return (state, yaw, visible) => {
    const { player: p, ship, time, piloting } = state;
    root.visible = visible;
    root.position.copy(p.pos);
    root.rotation.y = yaw;
    const speed = p.onIsland ? p.vel.length() : p.vel.distanceTo(ship.vel);
    const stride = piloting ? 0 : Math.sin(time * 11) * Math.min(1, speed / 4.5);
    for (const { arm, leg, side } of limbs) {
      if (p.climb) {
        const reach = side * Math.sin(6 * Math.PI * p.climb.progress);
        arm.rotation.x = 2.32 + reach * 0.61;
        arm.rotation.z = side * 0.12;
        leg.rotation.x = 0.4 - reach * 0.38;
        continue;
      }
      leg.rotation.x = p.grounded ? side * stride * 0.62 : side * 0.38 - 0.21;
      arm.rotation.x = p.rope && side === 1 ? 2.32 : piloting ? 1.4 : -leg.rotation.x;
      arm.rotation.z = side * (p.grounded ? 0.09 : 0.59);
    }
    return limbs[1].arm;
  };
}
