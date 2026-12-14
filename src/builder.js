import { cell, core, disconnected, piece, placementError } from "./hull.js";

const byId = (id) => document.getElementById(id);
const help = "Bow ↑  ·  Tap + to add a tile, or a plank to remove it.";

export function builder(change) {
  let parts,
    ghost,
    angle = 0;
  const grid = byId("grid");
  const cells = [];
  function switchTab(build) {
    byId("builder").hidden = !build;
    byId("systemsView").hidden = build;
    byId("systems").setAttribute("aria-pressed", String(!build));
    byId("build").setAttribute("aria-pressed", String(build));
    ghost = null;
    angle = 0;
  }
  byId("systems").onclick = () => switchTab(false);
  byId("build").onclick = () => switchTab(true);
  byId("orbitLeft").onclick = () => {
    angle -= Math.PI / 4;
  };
  byId("orbitRight").onclick = () => {
    angle += Math.PI / 4;
  };
  for (let x = 5; x >= -5; x--)
    for (let z = -5; z <= 5; z++) {
      const button = document.createElement("button");
      const id = cell(x, z);
      button.dataset.cell = id;
      grid.append(button);
      cells.push({ x, z, id, button });
      const preview = () => {
        const p = piece("tile", x, z);
        const issue = placementError(parts, p);
        ghost = parts[id] || core(x, z) ? null : { ...p, invalid: !!issue };
        byId("hint").textContent = parts[id]
          ? `Remove deck · ${parts[id].health}% health`
          : issue || "Add deck · 24 kg";
      };
      button.onpointerenter = preview;
      button.onfocus = preview;
      button.onclick = () => {
        const p = piece("tile", x, z);
        if (parts[id]) change((next) => delete next[id]);
        else if (!placementError(parts, p))
          change((next) => {
            next[id] = p;
          });
        else preview();
      };
    }
  grid.onpointerleave = () => {
    ghost = null;
    byId("hint").textContent = help;
  };
  return {
    reset: () => switchTab(false),
    refresh(draft) {
      parts = draft;
      ghost = null;
      const loose = disconnected(parts);
      for (const { x, z, id, button } of cells) {
        const occupied = parts[id];
        const socket = !placementError(parts, piece("tile", x, z));
        button.className = loose.includes(id)
          ? "invalid"
          : occupied
            ? "installed"
            : core(x, z)
              ? "core"
              : socket
                ? "socket"
                : "";
        button.textContent = occupied
          ? "▤"
          : core(x, z)
            ? x === 4 && z === 0
              ? "▲"
              : ""
            : socket
              ? "+"
              : "·";
        button.setAttribute(
          "aria-label",
          `${occupied ? "Remove tile" : socket ? "Add tile" : "Blocked"} at ${x}, ${z}`,
        );
      }
      byId("hint").textContent = help;
      return loose.length ? "Reconnect the red tiles or remove them." : "";
    },
    get ghost() {
      return ghost;
    },
    get angle() {
      return angle;
    },
    get active() {
      return !byId("builder").hidden;
    },
  };
}
