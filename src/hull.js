// Ship-local coordinates in metres, +X forward, +Z starboard.
export const catalog = {
  tile: { name: "Deck", mass: 24, symbol: "▤" },
  beam: { name: "Beam", mass: 36, symbol: "╪" },
  keel: { name: "Keel", mass: 62, symbol: "◆" },
  riser: { name: "Raised deck", mass: 50, symbol: "↥" },
  panel: { name: "Sloped panel", mass: 16, symbol: "◩", edge: true },
};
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

function connections(parts, p) {
  const { x, z, y, type, rotation } = p;
  if (type === "riser") return [cell(x, z)].filter((id) => parts[id]?.type === "beam");
  const links = [];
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
    if (type === "keel" && (other.type !== "keel" || dz)) continue;
    links.push(id);
  }
  return links;
}

export function placementError(parts, p) {
  const { x, z, y, type } = p;
  if (parts[cell(x, z, y)] || (!custom(parts) && core(x, z))) return "Occupied socket";
  if (Math.abs(x) > 5 || Math.abs(z) > 5) return "Outside frame";
  if (!custom(parts)) {
    if (type === "keel") return "Start a new hull to extend the keel";
    if (x === -5 && Math.abs(z) === 3) return "Keep the propellers clear";
    if (Math.abs(z) === 2 && Math.abs(x) > 1) return "Keep the rails and engines clear";
  }
  if (type === "keel" && (z !== 0 || y !== 0)) return "Extend the keel fore or aft";
  if (type === "riser" && y !== 2) return "Choose the upper level over a beam";
  if (!connections(parts, p).length) {
    if (type === "riser") return "Place a beam directly below first";
    if (type === "panel") return "Rotate the slope to face away from an edge";
    return "Connect to a supported edge";
  }
  return "";
}

export function disconnected(parts) {
  const reached = new Set(["hull"]);
  const blocks = pieces(parts);
  let count;
  do {
    count = reached.size;
    for (const [id, p] of blocks) {
      if (!reached.has(id) && connections(parts, p).some((n) => reached.has(n))) reached.add(id);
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
export function deckHeight(parts, from, to, bank, walking) {
  const levels = new Set([0, ...pieces(parts).map(([, p]) => p.y)]);
  for (const h of [...levels].sort((a, b) => b - a)) {
    if (from.y < h - 0.001 || (to.y > h + 0.00001 && !(walking && Math.abs(from.y - h) < 0.001)))
      continue;
    const z = to.z - (to.y - h) * Math.tan(bank);
    if (supported(parts, to.x, z, h)) return h;
  }
  return null;
}
