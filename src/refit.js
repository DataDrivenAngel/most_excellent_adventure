import { PerspectiveCamera, Vector3 } from "../vendor/three.module.min.js";
import { collide } from "./contact.js";
import { engines, mounts, stats } from "./parts.js";

const byId = (id) => document.getElementById(id);

export function refit() {
  const dialog = byId("yard");
  let ship, draft;
  const camera = new PerspectiveCamera(55, 1, 0.1, 500);
  const bays = mounts.map((id) => {
    const label = document.createElement("label");
    const title = document.createElement("span");
    const select = document.createElement("select");
    select.name = id;
    for (const [type, engine] of Object.entries(engines)) {
      select.add(new Option(engine.name, type));
    }
    select.onchange = () => {
      draft[id] = { type: select.value, health: 100 };
      refresh();
    };
    label.append(title, select);
    byId("bays").append(label);
    return { id, title, select };
  });
  function refresh() {
    byId("frame-health").textContent =
      `Hull ${draft.hull.health}%   ·   Mast ${draft.mast.health}%`;
    for (const { id, title, select } of bays) {
      const part = draft[id];
      title.textContent =
        (id === "port" ? "Port" : "Starboard") +
        (part.type === "empty" ? "" : ` · ${part.health}%`);
      select.value = part.type;
    }
    const { mass, acceleration, climb, bias } = stats(draft);
    byId("mass").textContent = `${mass} kg`;
    byId("accel").textContent = `${acceleration.toFixed(1)} m/s²`;
    byId("climb").textContent = `${climb.toFixed(1)} m/s`;
    const blocked = mounts.some(
      (id) =>
        ship.parts[id].type === "empty" &&
        draft[id].type !== "empty" &&
        collide({ ...ship, parts: draft, pos: ship.pos.clone(), vel: ship.vel.clone() }, id),
    );
    byId("balance").textContent = blocked
      ? "Move clear of the cliff to fit this engine."
      : !acceleration
        ? "No thrust. Fit or repair an engine."
        : bias === 0
          ? "Balanced thrust · flies straight"
          : `Pulls to ${bias > 0 ? "port" : "starboard"} under thrust`;
    byId("apply").disabled = blocked;
    byId("repair").disabled = Object.values(draft).every((part) => part.health === 100);
  }
  byId("repair").onclick = () => {
    for (const part of Object.values(draft)) part.health = 100;
    refresh();
  };
  byId("cancel").onclick = () => dialog.close();
  byId("apply").onclick = () => {
    ship.parts = draft;
    ship.impact = null;
    dialog.close();
  };
  return {
    dialog,
    show(current) {
      ship = current;
      draft = structuredClone(ship.parts);
      refresh();
      dialog.showModal();
    },
    preview(boat, updateParts) {
      updateParts(draft, ship.spin);
      const panel = dialog.getBoundingClientRect();
      const below = panel.width > innerWidth / 2;
      const width = below ? innerWidth : panel.left;
      const height = below ? panel.top : innerHeight;
      const scale = innerHeight / Math.min(width, height);
      camera.setViewOffset(
        innerWidth,
        innerHeight,
        (innerWidth - width) / 2,
        (innerHeight - height) / 2,
        innerWidth,
        innerHeight,
      );
      const target = boat.localToWorld(new Vector3(-2, 0.65, 0));
      camera.position
        .set(-9, 4.5, 1.4)
        .multiplyScalar(scale)
        .applyQuaternion(boat.quaternion)
        .add(target);
      camera.lookAt(target);
      return camera;
    },
  };
}
