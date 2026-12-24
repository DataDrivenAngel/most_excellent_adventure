import { Group } from "../vendor/three.module.min.js";
import { makePilot } from "./pilot.js";
import { makeShip } from "./ship.js";
import { view } from "./world.js";

export function worldView(scene) {
  const pilots = new Map(),
    ships = new Map();
  function prune(items, live) {
    for (const [id, item] of items) {
      if (live.has(id)) continue;
      item.root.removeFromParent();
      item.root.traverse((o) => o.geometry?.dispose());
      items.delete(id);
    }
  }
  function update(world, state, preview) {
    const boats = [],
      live = new Set(),
      people = new Set();
    for (const ship of world?.ships.values() ?? []) {
      if (ship.id === state.ship.id) continue;
      live.add(ship.id);
      if (!ships.has(ship.id)) {
        const model = makeShip();
        model.root = model.boat;
        scene.add(model.boat);
        ships.set(ship.id, model);
      }
      const { boat, updateParts } = ships.get(ship.id);
      boat.visible = !preview;
      boat.userData.ship = ship;
      boat.position.copy(ship.pos);
      boat.rotation.set(ship.bank, ship.yaw, 0, "YXZ");
      updateParts(ship.parts, ship.spin);
      boat.updateMatrixWorld();
      boats.push(boat);
    }
    for (const p of world?.players.values() ?? []) {
      if (p.id === state.player.id || !p.active) continue;
      people.add(p.id);
      if (!pilots.has(p.id)) {
        const root = new Group();
        scene.add(root);
        pilots.set(p.id, { root, draw: makePilot(root) });
      }
      pilots.get(p.id).draw(view(world, p), p.yaw, !preview && !!p.visible);
    }
    prune(ships, live);
    prune(pilots, people);
    return boats;
  }
  return update;
}
