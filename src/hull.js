// Sockets are one metre apart, +X forward, +Z starboard.
export const catalog = { tile: { name: "Deck", mass: 24, symbol: "▤" } };
export const directions = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];
export const cell = (x, z, y = 0) => `p${x}_${z}_${y}`;
export const core = (x, z) => Math.abs(x) <= 4.65 && Math.abs(z) <= 1.55;
export const pieces = (parts) => Object.entries(parts).filter(([, p]) => p.x !== undefined);
export function piece(type, x, z, y = 0, rotation = 0) {
  return { type, x, z, y, rotation, health: 100 };
}

export function sockets(parts, x, z, y) {
  return directions
    .map(([dx, dz]) => {
      const a = x + dx,
        b = z + dz;
      if (!y && core(a, b) && Math.abs(a) <= 1 && Math.abs(b) === 1 && x === a) return "hull";
      return cell(a, b, y);
    })
    .filter((id) => parts[id]);
}

export function placementError(parts, p) {
  const { x, z, y } = p;
  if (parts[cell(x, z, y)] || core(x, z)) return "Occupied socket";
  if (Math.abs(x) > 5 || Math.abs(z) > 5) return "Outside frame";
  if (x === -5 && Math.abs(z) === 3) return "Keep the propellers clear";
  if (Math.abs(z) === 2 && (x < -1 || x > 1)) return "Keep the rails and engines clear";
  if (!sockets(parts, x, z, y).length) return "Connect to a deck edge";
  return "";
}

export function disconnected(parts) {
  const reached = new Set(["hull"]);
  const blocks = pieces(parts);
  let count;
  do {
    count = reached.size;
    for (const [id, p] of blocks) {
      if (!reached.has(id) && sockets(parts, p.x, p.z, p.y).some((n) => reached.has(n)))
        reached.add(id);
    }
  } while (count !== reached.size);
  return blocks.filter(([id]) => !reached.has(id)).map(([id]) => id);
}

export function supported(parts, x, z, y = 0) {
  if (y === 0 && core(x, z)) return true;
  return pieces(parts).some(
    ([, p]) => p.y === y && Math.abs(p.x - x) <= 0.50001 && Math.abs(p.z - z) <= 0.50001,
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
