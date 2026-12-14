import {
  bare,
  catalog,
  cell,
  custom,
  engines,
  launchError,
  piece,
  pieces,
  placementError,
} from "./hull.js";
import { mounts, starter } from "./parts.js";

// Persist only the design. Rebuild health, render data and physics on load.
export function blueprint(parts) {
  const layout = {
    version: 1,
    keel: "hull",
    base: custom(parts) ? "keel" : "starter",
    placements: [],
  };
  if (!custom(parts)) layout.engines = mounts.map((id) => parts[id].type);
  for (const [id, { type, x, y, z, rotation }] of pieces(parts)) {
    layout.placements.push({ id, type, x, y, z, rotation });
  }
  return layout;
}

function requireValid(condition, message = "Invalid part in this design.") {
  if (!condition) throw new Error(message);
}

export function assemble(layout) {
  requireValid(layout?.version === 1, "Unsupported design version.");
  requireValid(
    layout.keel === "hull" && ["starter", "keel"].includes(layout.base),
    "Missing hull.",
  );
  const fixed = layout.base === "starter";
  const parts = fixed ? starter() : {};
  if (fixed) {
    requireValid(Array.isArray(layout.engines) && layout.engines.length === mounts.length);
    mounts.forEach((id, i) => {
      const type = layout.engines[i];
      requireValid(typeof type === "string" && Object.hasOwn(engines, type));
      parts[id].type = type;
    });
  }
  requireValid(Array.isArray(layout.placements) && layout.placements.length <= 363);
  for (const data of layout.placements) {
    requireValid(data && typeof data === "object");
    const { id, type, x, y, z, rotation } = data;
    requireValid(typeof type === "string" && Object.hasOwn(catalog, type));
    requireValid(
      [x, y, z, rotation].every(Number.isInteger) &&
        [0, 1, 2].includes(y) &&
        rotation >= 0 &&
        rotation < 4,
    );
    requireValid(id === cell(x, z, y) && !Object.hasOwn(parts, id), "Duplicate or misplaced part.");
    requireValid(!catalog[type].system || rotation === 0);
    parts[id] = piece(type, x, z, y, rotation);
  }
  if (!fixed)
    requireValid(
      parts.hull?.type === bare().hull.type && parts.hull.rotation === 0,
      "Missing keel.",
    );
  // Validate the whole graph independently of save order, including closed loops.
  for (const [id, p] of pieces(parts)) {
    if (id === "hull") continue;
    const others = { ...parts };
    delete others[id];
    const issue = placementError(others, p);
    requireValid(!issue, issue);
  }
  const issue = launchError(parts);
  requireValid(!issue, issue);
  return parts;
}

const prefix = "skylark.hull.";
export function library(storage) {
  return {
    names() {
      const entries = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key?.startsWith(prefix)) entries.push(key.slice(prefix.length));
      }
      return entries.sort();
    },
    save(name, parts) {
      requireValid(name.trim() && name.length <= 40, "Enter a name up to 40 characters.");
      const plan = blueprint(parts);
      assemble(plan);
      storage.setItem(prefix + name, JSON.stringify(plan));
    },
    load(name) {
      const raw = storage.getItem(prefix + name);
      requireValid(raw, "Select a saved design.");
      return assemble(JSON.parse(raw));
    },
  };
}
