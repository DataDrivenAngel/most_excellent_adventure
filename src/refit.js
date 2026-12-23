import { PerspectiveCamera, Vector3 } from "../vendor/three.module.min.js";
import { builder } from "./builder.js";
import { collide } from "./contact.js";
import { custom, healthOf, incline, inSupport, launchError, pieces, supported } from "./hull.js";
import { liftStatus } from "./lift-readout.js";
import { engines, mounts, stats } from "./parts.js";
import { deckLocal, install } from "./sim.js";

const byId = (id) => document.getElementById(id);

export function refit(apply = install) {
  const dialog = byId("yard");
  let ship, draft, state, replacing, repaired;
  const past = [],
    future = [];
  function change(edit) {
    const next = structuredClone(draft);
    past.push({ draft, replacing });
    future.length = 0;
    const design = edit(next);
    if (design) replacing = true;
    draft = design ?? next;
    refresh();
  }
  function restore(from, to) {
    if (!from.length) return;
    to.push({ draft, replacing });
    ({ draft, replacing } = from.pop());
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
      ? `${pieces(draft).length} parts · Fit engine pods beside beams in Build deck.`
      : `Hull ${healthOf(draft.hull)}%   ·   Mast ${healthOf(draft.mast)}%`;
    for (const { id, title, select } of bays) {
      const part = draft[id];
      if (!part) continue;
      title.textContent =
        (id === "port" ? "Port" : "Starboard") +
        (part.type === "empty" ? "" : ` · ${healthOf(part)}%`);
      select.value = part.type;
    }
    const { mass, acceleration, climb, bias, center, height } = stats(draft);
    const marker = byId("center");
    marker.hidden = !center;
    if (center) {
      marker.style.left = `${50 + (center.z * 100) / 11}%`;
      marker.style.top = `${50 - (center.x * 100) / 11}%`;
    }
    byId("mass").textContent = `${mass} kg`;
    byId("accel").textContent = `${acceleration.toFixed(1)} m/s²`;
    byId("climb").textContent = `${climb.toFixed(1)} m/s`;
    byId("cg").textContent = `${height.toFixed(2)} m`;
    byId("cg").classList.toggle("high", height >= 0.4);
    let issue = build.refresh(draft);
    const feet = deckLocal(ship, state.player.pos);
    issue ||= launchError(draft);

    if (!replacing && !state.piloting) {
      const slope = incline(draft, feet, ship.bank);
      const safe =
        slope !== null
          ? Math.abs(feet.y - slope) < 0.001
          : [0, 2].some((y) => Math.abs(feet.y - y) < 0.001 && supported(draft, feet.x, feet.z, y));
      if (!safe || inSupport(draft, feet)) issue = "Move off this square before editing it.";
    }
    const added = Object.keys(draft).filter(
      (id) =>
        !ship.parts[id] ||
        ship.parts[id].type !== draft[id].type ||
        draft[id].rotation !== ship.parts[id].rotation,
    );
    const blocked =
      !issue &&
      added.some((id) =>
        collide({ ...ship, parts: draft, pos: ship.pos.clone(), vel: ship.vel.clone() }, id),
      );
    byId("balance").textContent =
      issue ||
      (blocked
        ? "Move clear of the cliff to fit this part."
        : !acceleration
          ? "No thrust. Fit or repair an engine."
          : Math.abs(bias) < 0.00001
            ? "Balanced thrust · flies straight"
            : `Pulls to ${bias > 0 ? "port" : "starboard"} under thrust`);
    if (!issue && !blocked && height >= 0.4)
      byId("balance").textContent += " · High load, more roll";
    // Lift-vs-weight check before committing: only meaningful when lift pods are
    // the lift source, so a pod-less craft (which flies on engines/sail) is not
    // flagged. liftStatus is the pure, tested comparison (src/lift-readout.js).
    const lift = liftStatus(draft);
    const overweight = lift.capacity > 0 && !lift.within;
    if (overweight)
      byId("balance").textContent +=
        ` · Overweight: lift ${(lift.capacity / 1000).toFixed(1)} kN < load ${(lift.weight / 1000).toFixed(1)} kN`;
    byId("balance").classList.toggle("over", overweight);
    byId("apply").disabled = blocked || !!issue;
    byId("repair").disabled = Object.values(draft).every((part) => part.health === 100);
  }
  byId("repair").onclick = () => {
    repaired = true;
    change((next) => {
      for (const part of Object.values(next)) part.health = 100;
    });
  };
  byId("cancel").onclick = () => dialog.close();
  byId("apply").onclick = () => {
    apply(state, draft, replacing, repaired);
    dialog.close();
  };
  return {
    dialog,
    get parts() {
      return draft;
    },
    show(current) {
      repaired = false;
      replacing = false;
      state = current;
      ship = state.ship;
      past.length = future.length = 0;
      build.reset();
      draft = structuredClone(ship.parts);
      refresh();
      dialog.showModal();
    },
    preview(boat, updateParts) {
      const view = build.view;
      updateParts(draft, ship.spin, build.ghost, view);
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
      const target = boat.localToWorld(
        new Vector3(build.active ? 0 : -2, view?.mode === "split" ? 2 : 0.65, 0),
      );
      camera.position
        .set(
          ...(view?.mode === "split" ? [-13, 7, 0] : build.active ? [-9, 13, 0] : [-9, 4.5, 1.4]),
        )
        .applyAxisAngle(new Vector3(0, 1, 0), build.angle)
        .multiplyScalar(scale * build.zoom)
        .applyQuaternion(boat.quaternion)
        .add(target);
      camera.lookAt(target);
      return camera;
    },
  };
}
