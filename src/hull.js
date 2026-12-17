export const engines = {
  cruise: { name: "Cruise", mass: 100, thrust: 4000, color: 0x12506a },
  racing: { name: "Racing", mass: 175, thrust: 5900, color: 0xd84427 },
  light: { name: "Light", mass: 45, thrust: 2700, color: 0x41b89a },
  empty: { name: "Empty", mass: 0, thrust: 0 },
};
// Ship-local coordinates in metres, +X forward, +Z starboard.
export const catalog = {
  helm: { name: "Helm", symbol: "☸", mass: 65, system: true },
  sail: { name: "Mast & sail", symbol: "⚑", mass: 110, system: true },
  tile: { name: "Deck", mass: 24, symbol: "▤" },
  beam: { name: "Beam", mass: 36, symbol: "╪" },
  keel: { name: "Keel", mass: 62, symbol: "◆" },
  riser: { name: "Raised deck", mass: 50, symbol: "R", upper: true },
  pillar: { name: "Pillar", mass: 18, symbol: "P", upper: true, edge: true },
  stairs: { name: "Stairs", symbol: "S", mass: 38, upper: true, edge: true, access: true, run: 1 },
  ramp: { name: "Ramp", symbol: "/", mass: 40, upper: true, edge: true, access: true, run: 2 },
  ladder: { name: "Ladder", symbol: "H", mass: 12, upper: true, edge: true, access: true },
  hatch: { name: "Open hatch", symbol: "□", mass: 10, upper: true, edge: true },
  panel: { name: "Sloped panel", mass: 16, symbol: "◩", edge: true },
  // A placed crate may carry a `contents` array of { item, qty }; its catalog
  // mass is the empty tare (cargo.ITEMS.crate_empty_tare) and parts.stats adds
  // the contents mass on top. shortcut: not yet surfaced in the builder UI.
  crate: { name: "Cargo crate", mass: 12, symbol: "▣", edge: true },
  // A fin bites the air and bleeds off sideways drift; sim.fly damps leeway when
  // one is fitted. An edge part like a panel. shortcut: not surfaced in the
  // builder UI yet, and every fin damps equally regardless of where it sits.
  fin: { name: "Fin", mass: 22, symbol: "⊿", edge: true },
  // Energy parts (roadmap sec 5). `store` is power capacity, `tank` is fuel
  // capacity, `recharge` is power-per-second a generator adds while burning
  // fuel. sim.fly reads these: with a store fitted, powered engines draw charge
  // and go dead when it empties; a generator burns fuel to refill it. shortcut:
  // flat capacities/rates, not surfaced in the builder UI yet.
  power: { name: "Power store", mass: 90, symbol: "⚡", edge: true, store: 1000 },
  fuel: { name: "Fuel tank", mass: 70, symbol: "⛟", edge: true, tank: 800 },
  generator: { name: "Generator", mass: 130, symbol: "⚙", edge: true, recharge: 120 },
};
for (const [type, engine] of Object.entries(engines)) {
  if (type !== "empty")
    catalog[type] = {
      name: `${engine.name} pod`,
      symbol: "↑",
      mass: engine.mass,
      edge: true,
      system: true,
    };
}
// Lift pods give upward force (keys match lift.js LIFT); sim.fly compares the
// installed capacity to the ship's weight to decide rise or descent. Placed on
// the deck like an engine pod. shortcut: no builder UI or placement cap for them
// yet (TRINITY's slice / a follow-up); multiple pods stack their capacity.
catalog.lift = { name: "Lift pod", symbol: "⇑", mass: 120, edge: true };
catalog.liftLight = { name: "Light lift pod", symbol: "⇞", mass: 70, edge: true };
// Materials scale a part's catalog mass and how well it resists impact damage.
// Wood is the default (factor and durability 1), so a part with no `material`
// field weighs and wears exactly as before; metal is heavier and tougher.
export const materials = {
  wood: { name: "Wood", factor: 1, durability: 1 },
  metal: { name: "Metal", factor: 2.5, durability: 2.5 },
};
// Guard with hasOwn so a client-supplied `material` of "constructor",
// "__proto__" etc. cannot reach an inherited Object.prototype member and
// produce a factor-less record (NaN mass); unknown materials fall back to wood.
export const materialOf = (p) =>
  Object.hasOwn(materials, p.material) ? materials[p.material] : materials.wood;
export const massOf = (p) => catalog[p.type].mass * materialOf(p).factor;
// A part's health wherever it feeds a number. Anything that is not a finite
// number (NaN, Infinity, null, a missing field, a string) counts as 0, broken,
// so a corrupt record can never turn ship state into NaN.
export const healthOf = (p) => (Number.isFinite(p?.health) ? p.health : 0);
export const directions = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];
export const cell = (x, z, y = 0) => (!x && !z && !y ? "hull" : `p${x}_${z}_${y}`);
export const core = (x, z) => Math.abs(x) <= 4.65 && Math.abs(z) <= 1.55;
export const pieces = (parts) => Object.entries(parts).filter(([, p]) => p.x !== undefined);
export const custom = (parts) => parts.hull.type === "keel";
export function piece(type, x, z, y = 0, rotation = 0) {
  return { type, x, z, y, rotation, health: 100 };
}
export function bare() {
  return { hull: piece("keel", 0, 0) };
}

// Piece types a player can stand on.
export const footings = ["beam", "tile", "keel"];

function footing(parts, x, z) {
  if (!custom(parts) && core(x, z)) return "hull";
  const id = cell(x, z);
  return footings.includes(parts[id]?.type) ? id : null;
}

// Access pieces point uphill. A ramp also occupies the square behind its top.
export function along(p, distance) {
  const [dx, dz] = directions[p.rotation];
  return { x: p.x + dx * distance, z: p.z + dz * distance };
}

export function rampOver(parts, x, z) {
  for (const [i, [dx, dz]] of directions.entries()) {
    const p = parts[cell(x + dx, z + dz, 2)];
    if (p?.type === "ramp" && p.rotation === i) return p;
  }
}

function accessEnds(parts, p) {
  const top = along(p, 1);
  const low = along(p, p.type === "ramp" ? -1 : 0);
  const landing = cell(top.x, top.z, 2);
  const floor = footing(parts, low.x, low.z);
  if (!floor || !parts[landing] || catalog[parts[landing].type].edge) return [];
  return [landing, floor];
}

// Reserve the boom behind a custom mast and the fixed rigging on Skylark.
// Check both installation orders, including reassembly from a saved design.
function clearance(parts, { x, z, y, type }) {
  if (!y) {
    if (
      catalog[type].system &&
      (parts[cell(x, z, 1)] || parts[cell(x, z, 2)] || rampOver(parts, x, z))
    )
      return "Keep this column clear above the module";
    if (
      type === "sail" &&
      [1, 2].some(
        (d) => parts[cell(x - d, z, 2)] || parts[cell(x - d, z, 1)] || rampOver(parts, x - d, z),
      )
    )
      return "Leave two squares behind the mast clear";
    return "";
  }
  if (rampOver(parts, x, z)) return "Keep the foot of the ramp clear";
  if (catalog[parts[cell(x, z)]?.type]?.system) return "Keep the module below clear";
  if ([1, 2].some((d) => parts[cell(x + d, z)]?.type === "sail"))
    return "Keep the sail and boom clear";
  if (!custom(parts)) {
    if (!z && x >= -4 && x <= 3) return "Keep the mast and rigging clear";
    if (x <= -2 && x >= -4 && z === 1) return "Keep the helm and boarding area clear";
    if ((x === -1 || x === -2) && z === -1) return "Keep the lookout clear";
    if (x === 1 && Math.abs(z) === 1) return "Keep the mast stays clear";
  }
  const top = parts[cell(x, z, 2)];
  if (type === "pillar" && top && !["tile", "beam"].includes(top.type))
    return "Only a deck or beam fits on a pillar";
  if (y === 2 && parts[cell(x, z, 1)] && !["tile", "beam"].includes(type))
    return "Place a deck or beam on the pillar";
  return "";
}

function connections(parts, p) {
  const { x, z, y, type, rotation } = p;
  if (catalog[type].access) return accessEnds(parts, p);
  if (type === "riser" || type === "pillar") {
    const base = footing(parts, x, z);
    return base ? [base] : [];
  }
  const links = [];
  if (y === 2 && (type === "tile" || type === "beam") && parts[cell(x, z, 1)]?.type === "pillar")
    links.push(cell(x, z, 1));
  for (const [i, [dx, dz]] of directions.entries()) {
    const a = x + dx,
      b = z + dz;
    if (type === "panel" && i !== (rotation + 2) % 4) continue;
    if (!custom(parts) && !y && Math.abs(a) <= 1 && Math.abs(b) === 1 && x === a) {
      links.push("hull");
      continue;
    }
    const id = cell(a, b, y);
    const other = parts[id];
    if (!other || other.x === undefined || catalog[other.type].edge) continue;
    if (type === "keel" && (!["keel", "helm", "sail"].includes(other.type) || dz)) continue;
    if (engines[type] && other.type !== "beam") continue;
    links.push(id);
  }
  return links;
}

export function placementError(parts, p) {
  const { x, z, y, type } = p;
  if (parts[cell(x, z, y)] || (!custom(parts) && y === 0 && core(x, z))) return "Occupied socket";
  if (Math.abs(x) > 5 || Math.abs(z) > 5) return "Outside frame";
  if (type === "pillar" ? y !== 1 : y !== 0 && y !== 2) return "Invalid mounting height";
  const clash = clearance(parts, p);
  if (clash) return clash;
  if (engines[parts[cell(x + 1, z, y)]?.type] || (engines[type] && parts[cell(x - 1, z, y)]))
    return "Leave an empty socket behind each propeller";
  if (catalog[type].system) {
    if (!custom(parts)) return "Choose New hull for custom systems";
    if (y !== 0) return "Use a main deck socket";
    if (!engines[type] && moduleOf(parts, type)) return "Only one of this part fits";
  }

  if (!custom(parts)) {
    if (type === "keel") return "Start a new hull to extend the keel";
    if (!y && x === -5 && Math.abs(z) === 3) return "Keep the propellers clear";
    if (!y && Math.abs(z) === 2 && Math.abs(x) > 1) return "Keep the rails and engines clear";
  }
  if (type === "keel" && (z !== 0 || y !== 0)) return "Extend the keel fore or aft";
  if (catalog[type].upper && y === 0) return "Choose Upper first";
  if (type === "ramp") {
    const low = along(p, -1);
    if (parts[cell(low.x, low.z, 2)]) return "Clear the square behind the ramp";
    const issue = clearance(parts, { ...p, ...low });
    if (issue) return issue;
  }
  if (!connections(parts, p).length) {
    if (catalog[type].access) return "Aim the arrow at an upper floor from a clear base";
    if (engines[type]) return "Fit a pod next to a beam";
    if (type === "riser" || type === "pillar") return "Build a deck or beam below first";
    if (y === 2 && type !== "panel") return "Start with Raised deck or a pillar";
    if (type === "panel") return "Rotate the slope to face away from an edge";
    return "Connect to a supported edge";
  }
  return "";
}

// Use the preferred orientation first, then try other uphill directions.
// Keep the original candidate if none fit so the editor can explain why.
export function snapAccess(parts, p) {
  if (!catalog[p.type].access || !placementError(parts, p)) return p;
  for (let turn = 1; turn < 4; turn++) {
    const next = { ...p, rotation: (p.rotation + turn) % 4 };
    if (!placementError(parts, next)) return next;
  }
  return p;
}

export function disconnected(parts) {
  const reached = new Set(["hull"]);
  const blocks = pieces(parts);
  let count;
  do {
    count = reached.size;
    for (const [id, p] of blocks) {
      if (reached.has(id)) continue;
      const links = connections(parts, p);
      const ready = (n) => reached.has(n);
      if (catalog[p.type].access ? links.length && links.every(ready) : links.some(ready))
        reached.add(id);
    }
  } while (count !== reached.size);
  return blocks.filter(([id]) => !reached.has(id)).map(([id]) => id);
}

export function supported(parts, x, z, y = 0) {
  if (!custom(parts) && y === 0 && core(x, z)) return true;
  return pieces(parts).some(
    ([, p]) =>
      !catalog[p.type].edge &&
      p.y === y &&
      Math.abs(p.x - x) <= 0.50001 &&
      Math.abs(p.z - z) <= 0.50001,
  );
}
// Intersect the walking surface along world vertical on a banked ship.
// Stair treads share the smooth incline so the camera never hops between steps.
export function incline(parts, point, bank = 0) {
  for (const p of Object.values(parts)) {
    const run = catalog[p.type]?.run;
    if (!run) continue;
    const [dx, dz] = directions[p.rotation];
    const slope = 2 / run;
    const x = point.x - p.x,
      z = point.z - p.z;
    const k = dz * slope * Math.tan(bank);
    const height = (2 + slope * (x * dx + z * dz - 0.5) - k * point.y) / (1 - k);
    const side = x * dz - (z - (point.y - height) * Math.tan(bank)) * dx;
    if (height >= -1e-6 && height <= 2.000001 && Math.abs(side) <= 0.5) return height;
  }
  return null;
}

export function deckHeight(parts, from, to, bank, walking) {
  const slope = incline(parts, to, bank);
  if (
    slope !== null &&
    ((walking && Math.abs(from.y - slope) < 0.26) || (from.y >= slope - 0.001 && to.y <= slope))
  )
    return slope;
  for (const h of [2, 0]) {
    const stepOff = walking && Math.abs(from.y - h) < 0.26;
    if (!stepOff && (from.y < h - 0.001 || to.y > h + 0.00001)) continue;
    const z = to.z - (to.y - h) * Math.tan(bank);
    if (supported(parts, to.x, z, h)) return h;
  }
  return null;
}

// Treat a post or the cross-braced pair under a raised deck as a barrier.
// Keep the same footprint in the refit safety check and the movement solver.
export function inSupport(parts, feet) {
  if (feet.y >= 1.78 || feet.y <= -1.72) return false;
  for (const p of Object.values(parts)) {
    if (p.type !== "pillar" && p.type !== "riser") continue;
    const x = Math.abs(feet.x - p.x),
      z = Math.abs(feet.z - p.z);
    if (p.type === "pillar" && x < 0.26 && z < 0.26) return true;
    if (p.type === "riser" && (p.rotation % 2 ? z < 0.24 && x < 0.59 : x < 0.24 && z < 0.59))
      return true;
  }
  return false;
}

export function moduleOf(parts, type) {
  return Object.values(parts).find((p) => p.type === type);
}

// The wheel includes the floor where the pilot stands. Keep headroom above it.
export function launchError(parts) {
  if (disconnected(parts).length) return "Reconnect the loose sections.";
  if (!custom(parts)) return "";
  if (!moduleOf(parts, "helm")) return "Add a helm on the main deck.";
  if (!moduleOf(parts, "sail")) return "Add a mast and sail on the main deck.";
  return "";
}

export function example(wide) {
  const parts = bare();
  const add = (type, x, z) => {
    parts[cell(x, z)] = piece(type, x, z);
  };
  for (let x = -3; x <= 3; x++) {
    add("keel", x, 0);
    for (const side of [-1, 1]) {
      add(x === -2 ? "beam" : "tile", x, side);
      if (wide) add("tile", x, 2 * side);
    }
  }
  add("helm", -2, 0);
  add("sail", 1, 0);
  for (const side of [-1, 1]) {
    if (wide) add("beam", -2, 2 * side);
    add("cruise", -2, (wide ? 3 : 2) * side);
  }
  return parts;
}

export function lookout() {
  const parts = example(true);
  const add = (type, x, z) => {
    parts[cell(x, z, 2)] = piece(type, x, z, 2);
  };
  for (let z = -2; z <= 2; z++) add(Math.abs(z) === 2 ? "riser" : "tile", 3, z);
  add("ramp", 2, 2);
  add("stairs", 2, -2);
  add("ladder", 2, 1);
  add("hatch", 2, 0);
  return parts;
}
