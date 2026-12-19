import { ITEMS } from "./cargo.js";
import { designs } from "./designs.js";
import {
  bare,
  catalog,
  cell,
  core,
  custom,
  disconnected,
  example,
  healthOf,
  lookout,
  massOf,
  materials,
  piece,
  placementError,
  rampOver,
  snapAccess,
} from "./hull.js";
import { liftStatus } from "./lift-readout.js";
import { starter } from "./parts.js";
import { cleanMaterial, cleanQty } from "./ui-input.js";

const byId = (id) => document.getElementById(id);

export function builder(change, refresh) {
  let parts,
    ghost,
    angle = 0,
    rotation = 0,
    zoom = 1;
  const grid = byId("grid"),
    tool = byId("tool"),
    layers = byId("layers");
  let upper = false,
    available = 0;
  const hint = byId("hint");
  function help() {
    if (catalog[tool.value].access) {
      if (available) return "Tap a green arrow to climb that way.";
      if (!Object.values(parts).some((p) => p.y === 2 && !catalog[p.type].edge))
        return "Place a Raised deck for the landing first.";
      return tool.value === "ramp"
        ? "Clear two squares beside a landing."
        : "Leave a clear floor beside the landing.";
    }
    if (tool.value === "hatch") return "Open hole for dropping or jumping through.";
    if (tool.value === "pillar") return "Add a pillar on +, then fit Deck above.";
    if (tool.value === "riser")
      return available
        ? "Tap + above a floor to add a raised deck."
        : "Add clear floors on Main for the posts.";
    if (upper) return "Tap + to extend. Add Stairs or Ladder to climb.";
    return "Bow ↑   ·   Tap + to build or a piece to remove.";
  }
  function chooseLevel(value) {
    upper = value;
    tool.value = upper && !Object.values(parts).some((p) => p.y) ? "riser" : "tile";
    refresh();
  }
  byId("mainLevel").onclick = () => chooseLevel(false);
  byId("upper").onclick = () => chooseLevel(true);
  const cells = [];
  for (const [type, info] of Object.entries(catalog)) tool.add(new Option(info.name, type));
  // Let the player build a part in Wood (default) or Metal. Created here so
  // index.html stays unchanged; it sits beside the piece picker in #tools.
  const material = document.createElement("select");
  material.id = "material";
  material.setAttribute("aria-label", "Build material");
  for (const [key, info] of Object.entries(materials)) material.add(new Option(info.name, key));
  byId("tools").insertBefore(material, byId("rotate"));
  material.onchange = refresh;
  // Crate loadout: the quantities stamped onto a crate as its `contents` when it
  // is placed. Every entry passes through cleanQty, so a blank, negative or
  // non-numeric field becomes 0 before it can reach the model (the numeric UI
  // boundary flagged in review). shortcut: one shared loadout for new crates; to
  // re-load a placed crate, remove it and drop a fresh one.
  const cargoItems = Object.keys(ITEMS).filter((item) => item !== "crate_empty_tare");
  const loadout = {};
  const crateEditor = document.createElement("fieldset");
  crateEditor.id = "crateLoadout";
  crateEditor.hidden = true;
  const legend = document.createElement("legend");
  legend.textContent = "Crate contents";
  crateEditor.append(legend);
  for (const item of cargoItems) {
    loadout[item] = 0;
    const field = document.createElement("label");
    field.textContent = `${item[0].toUpperCase()}${item.slice(1)} · ${ITEMS[item]} kg `;
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.step = "1";
    input.inputMode = "numeric";
    input.value = "0";
    input.setAttribute("aria-label", `${item} quantity per crate`);
    input.onchange = () => {
      const qty = cleanQty(input.value);
      loadout[item] = qty;
      input.value = String(qty); // reflect the sanitized value back into the field
    };
    field.append(input);
    crateEditor.append(field);
  }
  byId("hint").insertAdjacentElement("afterend", crateEditor);
  // Installed lift capacity against the loaded weight, so a player can see whether
  // the pods hold the ship. Numbers come from the pure lift-readout helper.
  const liftOut = document.createElement("div");
  liftOut.id = "liftReadout";
  liftOut.setAttribute("role", "status");
  liftOut.setAttribute("aria-live", "polite");
  crateEditor.insertAdjacentElement("afterend", liftOut);
  // A shortcut from the yard straight to the wheel: apply the design and take the
  // helm without leaving the dialog first. game.js wires the click to the sim's
  // helm-enter path; here we only enable it when the design actually has a helm.
  const takeHelm = document.createElement("button");
  takeHelm.id = "takeHelm";
  takeHelm.type = "button";
  takeHelm.textContent = "Take the helm";
  byId("apply").insertAdjacentElement("afterend", takeHelm);
  const crateContents = () =>
    cargoItems
      .map((item) => ({ item, qty: cleanQty(loadout[item]) }))
      .filter((entry) => entry.qty > 0);
  const openLibrary = designs(
    () => parts,
    (plan) => {
      tool.value = "tile";
      upper = false;
      change(() => plan);
    },
  );
  function switchTab(tab) {
    byId("builder").hidden = tab !== "build";
    byId("systemsView").hidden = tab !== "systems";
    byId("library").hidden = tab !== "designs";
    if (tab === "designs") openLibrary();
    for (const button of byId("tabs").children)
      button.setAttribute("aria-pressed", String(button.id === tab));
    ghost = null;
    angle = 0;
    zoom = 1;
  }
  for (const button of byId("tabs").children) button.onclick = () => switchTab(button.id);
  byId("newHull").onclick = () => {
    upper = false;
    tool.value = "tile";
    change(() => (custom(parts) ? starter() : bare()));
  };
  byId("examples").onchange = (e) => {
    const choice = e.target.value;
    if (!choice) return;
    tool.value = "tile";
    upper = choice === "lookout";
    change(() => (upper ? lookout() : example(choice === "raft")));
    e.target.value = "";
  };
  byId("orbitLeft").onclick = () => {
    angle -= Math.PI / 4;
  };
  byId("orbitRight").onclick = () => {
    angle += Math.PI / 4;
  };
  byId("zoom").onclick = () => {
    zoom = zoom === 1 ? 0.7 : 1;
  };
  byId("rotate").onclick = () => {
    rotation = (rotation + 1) % 4;
    refresh();
  };
  tool.onchange = () => {
    if (catalog[tool.value].upper) upper = true;
    if (tool.value === "keel" || catalog[tool.value].system) upper = false;
    refresh();
  };

  const candidate = (x, z) => {
    const p = piece(
      tool.value,
      x,
      z,
      tool.value === "pillar" ? 1 : upper ? 2 : 0,
      catalog[tool.value].system ? 0 : rotation,
    );
    // Only stamp a non-default material, so a wood part stays byte-identical to
    // what older designs and saves already hold (hull.js treats absent as wood).
    const chosen = cleanMaterial(material.value);
    if (chosen !== "wood") p.material = chosen;
    // A crate carries the current loadout; omit the field when empty so a bare
    // crate stays byte-identical to other parts.
    if (tool.value === "crate") {
      const contents = crateContents();
      if (contents.length) p.contents = contents;
    }
    return snapAccess(parts, p);
  };
  function fixed(x, z) {
    return !upper && ((!custom(parts) && core(x, z)) || (!x && !z));
  }
  for (let x = 5; x >= -5; x--)
    for (let z = -5; z <= 5; z++) {
      const button = document.createElement("button");
      grid.append(button);
      cells.push({ x, z, button });
      const preview = () => {
        const p = candidate(x, z),
          installed = parts[cell(x, z, p.y)];
        if (upper && rampOver(parts, x, z)) {
          ghost = null;
          hint.textContent = "Remove ramp";
          return;
        }
        const issue = placementError(parts, p);
        ghost = installed || fixed(x, z) ? null : { ...p, invalid: !!issue };
        byId("hint").textContent = fixed(x, z)
          ? "Fixed core"
          : installed
            ? `Remove ${catalog[installed.type].name} · ${healthOf(installed)}% health`
            : issue || `Add ${catalog[p.type].name} · ${Math.round(massOf(p))} kg`;
      };
      button.onpointerenter = preview;
      button.onfocus = preview;
      button.onclick = () => {
        const p = candidate(x, z),
          id = cell(x, z, p.y);
        if (fixed(x, z)) return preview();
        const tail = upper && rampOver(parts, x, z);
        if (tail)
          return change((next) => {
            delete next[cell(tail.x, tail.z, 2)];
          });
        if (parts[id])
          change((next) => {
            delete next[id];
          });
        else if (!placementError(parts, p)) {
          if (p.type === "riser" || p.type === "pillar") tool.value = "tile";
          change((next) => {
            next[id] = p;
          });
        } else preview();
      };
    }
  grid.onpointerleave = (event) => {
    ghost = null;
    if (event.pointerType === "touch") return;
    hint.textContent = help();
  };
  return {
    reset() {
      switchTab("systems");
      upper = false;
      tool.value = "tile";
      rotation = 0;
      layers.value = "focus";
    },
    refresh(draft) {
      parts = draft;
      ghost = null;
      if (upper && tool.value === "tile" && !Object.values(parts).some((p) => p.y))
        tool.value = "riser";
      const loose = disconnected(parts);
      const high = loose.filter((id) => draft[id].y > 0).length;
      for (const [id, selected, count] of [
        ["mainLevel", !upper, loose.length - high],
        ["upper", upper, high],
      ]) {
        const button = byId(id);
        button.setAttribute("aria-pressed", String(selected));
        button.classList.toggle("loose", count > 0);
        button.textContent =
          (id === "upper" ? "Upper" : "Main") +
          (count ? ` ! ${count}` : id === "upper" ? " · 2 m" : " · 0 m");
      }
      for (const opt of tool.options)
        opt.hidden = !custom(parts) && (catalog[opt.value].system || opt.value === "keel");
      if (tool.selectedOptions[0].hidden) tool.value = "tile";
      byId("rotate").disabled = !!catalog[tool.value].system;
      byId("rotate").textContent = `Turn ${"↑→↓←"[rotation]}`;
      byId("newHull").textContent = custom(parts) ? "Starter" : "New hull";
      available = 0;
      for (const { x, z, button } of cells) {
        const p = candidate(x, z);
        const id = cell(x, z, p.y),
          installed = parts[id];
        const tail = upper && rampOver(parts, x, z);
        const issue = placementError(parts, p);
        const socket = !issue;
        if (socket) available++;
        const locked = fixed(x, z);
        button.dataset.cell = id;
        button.className = loose.includes(id)
          ? "invalid"
          : locked
            ? "core"
            : installed
              ? "installed"
              : socket
                ? "socket"
                : "";
        const base = parts[cell(x, z)];
        if (upper && !installed && ((!custom(parts) && core(x, z)) || base))
          button.classList.add("below");
        if (upper && p.y === 2 && parts[cell(x, z, 1)]) button.classList.add("post");
        if (loose.some((key) => parts[key].x === x && parts[key].z === z && key !== id))
          button.classList.add("warning");
        let label = issue;
        button.textContent = "·";
        if (tail) {
          label = "Remove ramp";
          button.textContent = "⁄";
          button.classList.add("tail");
        } else if (locked) {
          label = "Fixed core";
          button.textContent =
            installed?.x !== undefined
              ? catalog[installed.type].symbol
              : x === 4 && z === 0
                ? "▲"
                : "";
        } else if (installed) {
          const info = catalog[installed.type];
          label = `Remove ${info.name}`;
          button.textContent = info.symbol;
          if (info.access) {
            button.textContent += "↑→↓←"[installed.rotation];
            button.classList.add("access");
          }
        } else if (socket) {
          const info = catalog[p.type];
          const heading = info.access ? ["forward", "right", "aft", "left"][p.rotation] : "";
          label = `Add ${info.name} ${heading}`.trim();
          button.textContent = info.access ? "↑→↓←"[p.rotation] : "+";
        }
        button.setAttribute("aria-label", `${label} at ${x}, ${z}`);
      }
      hint.textContent = help();
      crateEditor.hidden = tool.value !== "crate";
      const lift = liftStatus(parts);
      const kN = (n) => (n / 1000).toFixed(1);
      liftOut.textContent = lift.within
        ? `Lift ${kN(lift.capacity)} kN · Load ${kN(lift.weight)} kN · Spare ${kN(lift.remaining)} kN`
        : `Lift ${kN(lift.capacity)} kN · Load ${kN(lift.weight)} kN · Over by ${kN(-lift.remaining)} kN`;
      liftOut.classList.toggle("over", !lift.within);
      // The starter hull always carries its wheel; a custom hull needs a helm part.
      takeHelm.disabled = custom(parts) && !Object.values(parts).some((p) => p.type === "helm");
      if (!loose.length) return "";
      const where = high === loose.length ? "Upper" : high ? "both levels" : "Main";
      return `Loose pieces on ${where}. Reconnect or Undo.`;
    },
    get view() {
      return byId("builder").hidden ? null : { upper, mode: layers.value };
    },
    get ghost() {
      return ghost;
    },
    get angle() {
      return angle;
    },
    get zoom() {
      return zoom;
    },
    get active() {
      return byId("systemsView").hidden;
    },
  };
}
