import { PerspectiveCamera, Vector3 } from "../vendor/three.module.min.js";
import { builder } from "./builder.js";
import { collide } from "./contact.js";
import { custom, pieces, supported } from "./hull.js";
import { engines, mounts, stats } from "./parts.js";
import { deckLocal } from "./sim.js";

const byId = (id) => document.getElementById(id);

export function refit() {
  const dialog = byId("yard");
  let ship, draft, state;
  const past = [],
    future = [];
  function change(edit) {
    const next = structuredClone(draft);
    past.push(draft);
    future.length = 0;
    draft = edit(next) ?? next;
    refresh();
  }
  function restore(from, to) {
    if (!from.length) return;
    to.push(draft);
    draft = from.pop();
    refresh();
  }
  byId("undo").onclick = () => restore(past, future);
  byId("redo").onclick = () => restore(future, past);
  const build = builder(change, refresh);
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
      change((next) => {
        next[id] = { type: select.value, health: 100 };
      });
    };
    label.append(title, select);
    byId("bays").append(label);
    return { id, title, select };
  });
  function refresh() {
    byId("undo").disabled = !past.length;
    byId("redo").disabled = !future.length;
    byId("bays").hidden = custom(draft);
    byId("frame-health").textContent = custom(draft)
      ? "Frame preview · engine mounts come next"
      : `Hull ${draft.hull.health}%   ·   Mast ${draft.mast.health}%`;
    for (const { id, title, select } of bays) {
      const part = draft[id];
      if (!part) continue;
      title.textContent =
        (id === "port" ? "Port" : "Starboard") +
        (part.type === "empty" ? "" : ` · ${part.health}%`);
      select.value = part.type;
    }
    const { mass, acceleration, climb, bias } = stats(draft);
    byId("mass").textContent = `${mass} kg`;
    byId("accel").textContent = `${acceleration.toFixed(1)} m/s²`;
    byId("climb").textContent = `${climb.toFixed(1)} m/s`;
    let issue = build.refresh(draft);
    const feet = deckLocal(ship, state.player.pos);
    if (custom(draft)) issue ||= "Frame preview · return to Starter to fly.";
    else if (!supported(draft, feet.x, feet.z, Math.round(feet.y)))
      issue = "Step off that tile before removing it.";
    const added = pieces(draft)
      .filter(([id]) => !ship.parts[id])
      .map(([id]) => id);
    const blocked =
      !custom(draft) &&
      [...mounts, ...added].some(
        (id) =>
          (!ship.parts[id] || ship.parts[id].type === "empty") &&
          draft[id].type !== "empty" &&
          collide({ ...ship, parts: draft, pos: ship.pos.clone(), vel: ship.vel.clone() }, id),
      );
    byId("balance").textContent =
      issue ||
      (blocked
        ? "Move clear of the cliff to fit this part."
        : !acceleration
          ? "No thrust. Fit or repair an engine."
          : bias === 0
            ? "Balanced thrust · flies straight"
            : `Pulls to ${bias > 0 ? "port" : "starboard"} under thrust`);
    byId("apply").disabled = blocked || !!issue;
    byId("repair").disabled = Object.values(draft).every((part) => part.health === 100);
  }
  byId("repair").onclick = () => {
    change((next) => {
      for (const part of Object.values(next)) part.health = 100;
    });
  };
  byId("cancel").onclick = () => dialog.close();
  byId("apply").onclick = () => {
    ship.parts = draft;
    ship.impact = null;
    dialog.close();
  };
  return {
    dialog,
    get parts() {
      return draft;
    },
    show(current) {
      state = current;
      ship = state.ship;
      past.length = future.length = 0;
      build.reset();
      draft = structuredClone(ship.parts);
      refresh();
      dialog.showModal();
    },
    preview(boat, updateParts) {
      updateParts(draft, ship.spin, build.ghost);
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
      const target = boat.localToWorld(new Vector3(build.active ? 0 : -2, 0.65, 0));
      camera.position
        .set(...(build.active ? [-9, 13, 0] : [-9, 4.5, 1.4]))
        .applyAxisAngle(new Vector3(0, 1, 0), build.angle)
        .multiplyScalar(scale * build.zoom)
        .applyQuaternion(boat.quaternion)
        .add(target);
      camera.lookAt(target);
      return camera;
    },
  };
}
