import { designs } from "./designs.js";
import {
  bare,
  catalog,
  cell,
  core,
  custom,
  disconnected,
  example,
  piece,
  placementError,
} from "./hull.js";
import { starter } from "./parts.js";

const byId = (id) => document.getElementById(id);
const help = "Bow ↑  ·  Tap + to build, or a piece to remove it.";
export function builder(change, refresh) {
  let parts,
    ghost,
    angle = 0,
    rotation = 0,
    zoom = 1;
  const grid = byId("grid"),
    tool = byId("tool"),
    level = byId("level");
  const cells = [];
  for (const [type, info] of Object.entries(catalog)) tool.add(new Option(info.name, type));
  const openLibrary = designs(
    () => parts,
    (plan) => {
      tool.value = "tile";
      level.value = "0";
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
    level.value = "0";
    tool.value = "tile";
    change(() => (custom(parts) ? starter() : bare()));
  };
  byId("examples").onchange = (e) => {
    const choice = e.target.value;
    if (!choice) return;
    level.value = "0";
    tool.value = "tile";
    change(() => example(choice === "raft"));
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
    if (tool.value === "riser") level.value = "2";
    if (tool.value === "keel" || catalog[tool.value].system) level.value = "0";
    refresh();
  };
  level.onchange = refresh;
  const candidate = (x, z) =>
    piece(tool.value, x, z, Number(level.value), catalog[tool.value].system ? 0 : rotation);
  function fixed(x, z) {
    return (!custom(parts) && core(x, z)) || (!x && !z && level.value === "0");
  }
  for (let x = 5; x >= -5; x--)
    for (let z = -5; z <= 5; z++) {
      const button = document.createElement("button");
      grid.append(button);
      cells.push({ x, z, button });
      const preview = () => {
        const p = candidate(x, z),
          installed = parts[cell(x, z, p.y)];
        const issue = placementError(parts, p);
        ghost = installed || fixed(x, z) ? null : { ...p, invalid: !!issue };
        byId("hint").textContent = fixed(x, z)
          ? "Fixed core"
          : installed
            ? `Remove ${catalog[installed.type].name} · ${installed.health}% health`
            : issue || `Add ${catalog[p.type].name} · ${catalog[p.type].mass} kg`;
      };
      button.onpointerenter = preview;
      button.onfocus = preview;
      button.onclick = () => {
        const p = candidate(x, z),
          id = cell(x, z, p.y);
        if (fixed(x, z)) return preview();
        if (parts[id])
          change((next) => {
            delete next[id];
          });
        else if (!placementError(parts, p))
          change((next) => {
            next[id] = p;
          });
        else preview();
      };
    }
  grid.onpointerleave = () => {
    ghost = null;
    byId("hint").textContent = custom(parts)
      ? "Bow ↑  ·  White dot marks the center of mass."
      : help;
  };
  return {
    reset() {
      switchTab("systems");
      level.value = "0";
      tool.value = "tile";
      rotation = 0;
    },
    refresh(draft) {
      parts = draft;
      ghost = null;
      const loose = disconnected(parts);
      byId("rotate").disabled = !!catalog[tool.value].system;
      for (const opt of tool.options)
        opt.hidden = !custom(parts) && (catalog[opt.value].system || opt.value === "keel");
      if (tool.selectedOptions[0].hidden) tool.value = "tile";
      byId("rotate").textContent = `Turn ${"↑→↓←"[rotation]}`;
      byId("newHull").textContent = custom(parts) ? "Starter" : "New hull";
      for (const { x, z, button } of cells) {
        const p = candidate(x, z);
        const id = cell(x, z, p.y),
          installed = parts[id];
        const socket = !placementError(parts, p);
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
        button.textContent =
          installed?.x !== undefined
            ? catalog[installed.type].symbol
            : locked
              ? x === 4 && z === 0
                ? "▲"
                : ""
              : socket
                ? "+"
                : "·";
        button.setAttribute(
          "aria-label",
          `${locked ? "Core" : installed ? `Remove ${catalog[installed.type].name}` : socket ? `Add ${catalog[p.type].name}` : "Blocked"} at ${x}, ${z}`,
        );
      }
      byId("hint").textContent = custom(parts)
        ? "Bow ↑  ·  White dot marks the center of mass."
        : help;
      return loose.length ? "Reconnect loose pieces on both levels." : "";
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
