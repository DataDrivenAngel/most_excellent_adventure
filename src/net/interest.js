import { playerRow, shipRow } from "./snapshot.js";

export function poseCache(w) {
  const ships = new Map(),
    players = new Map();
  for (const s of w.ships.values()) ships.set(s.id, shipRow(s));
  for (const p of w.players.values())
    if (p.active) players.set(p.id, playerRow(p, w.ships.get(p.frame)));
  return { ships, players };
}

export function* visibleRows(world, p, cache, ranges) {
  yield cache.ships.get(p.frame);
  yield cache.players.get(p.id);
  const frame = world.tick / 3;
  for (const s of world.ships.values()) {
    if (s.id === p.frame) continue;
    const distance = s.pos.distanceTo(p.pos);
    const old = ranges.get(s.id);
    const period =
      distance < (old === 1 ? 60 : 50) || s.id === p.crew
        ? 1
        : distance < (old === 2 ? 275 : 250)
          ? 2
          : 10;
    ranges.set(s.id, period);
    if (frame % period === 0) yield cache.ships.get(s.id);
  }
  for (const other of world.players.values()) {
    if (!other.active || other === p) continue;
    const period = other.frame === p.frame ? 1 : ranges.get(other.frame);
    if (period !== 10 && frame % period === 0) yield cache.players.get(other.id);
  }
}
