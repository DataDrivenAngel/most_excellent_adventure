import {
  bare,
  catalog,
  cell,
  custom,
  engines,
  launchError,
  materials,
  piece,
  pieces,
  placementError,
} from "./hull.js";
import { mounts, starter } from "./parts.js";

// Persist only the design. Rebuild health, render data and physics on load.
export function blueprint(parts) {
  const layout = {
    version: 2,
    keel: "hull",
    base: custom(parts) ? "keel" : "starter",
    placements: [],
  };
  if (!custom(parts)) layout.engines = mounts.map((id) => parts[id].type);
  for (const [id, p] of pieces(parts)) {
    const { type, x, y, z, rotation } = p;
    const placement = { id, type, x, y, z, rotation };
    // Persist a non-default build material so a saved metal design reloads as
    // metal, with its heavier mass and handling intact. Wood parts omit the
    // field and stay byte-identical to a version 1 design.
    if (p.material && p.material !== "wood") placement.material = p.material;
    layout.placements.push(placement);
  }
  return layout;
}

function requireValid(condition, message = "Invalid part in this design.") {
  if (!condition) throw new Error(message);
}

export function assemble(layout) {
  requireValid(layout?.version === 1 || layout?.version === 2, "Unsupported design version.");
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
    // A material field is optional; when present it must name a known material.
    if (Object.hasOwn(data, "material")) {
      requireValid(
        typeof data.material === "string" && Object.hasOwn(materials, data.material),
        "Unknown build material.",
      );
      parts[id].material = data.material;
    }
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
