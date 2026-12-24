// Adapted from Breakout's playout.js (f66ba8d). Interpolate on the host
// timeline. Angles take the short arc and discrete fields never extrapolate.
export function delay(intervals) {
  const sorted = [...intervals].sort((a, b) => a - b);
  if (sorted.length < 4) return 65;
  const pct = (q) => sorted[Math.ceil(q * sorted.length) - 1];
  const median = pct(0.5);
  return Math.min(150, Math.max(50, median + Math.max(8, 2 * (pct(0.95) - median))));
}
export function sample(history, tick) {
  if (!history?.length) return;
  let i = history.length - 1;
  while (i > 0 && history[i].tick > tick) i--;
  const a = history[i],
    b = history[i + 1];
  if (!b) {
    const dt = Math.min(6, Math.max(0, tick - a.tick)) / 60;
    const out = a.row.slice();
    if (out[0] > 0 || (!(out[11] & 3) && !out[13]))
      for (let j = 2; j < 5; j++) out[j] += dt * out[j + 3];
    return out;
  }
  const x = a.row,
    y = b.row;
  if (x[1] !== y[1] || (x[0] < 0 && x[11] !== y[11])) return x;
  if (Math.hypot(x[2] - y[2], x[3] - y[3], x[4] - y[4]) > 6) return x;
  const t = Math.max(0, (tick - a.tick) / (b.tick - a.tick));
  const result = x.slice();
  const angle = x[0] > 0 ? 8 : 12;
  for (let j = 2; j < x.length; j++) {
    if (x[0] < 0 ? j === 11 : j >= 18) continue;
    const d = y[j] - x[j];
    result[j] += t * (j === angle ? Math.atan2(Math.sin(d), Math.cos(d)) : d);
  }
  return result;
}
export function timeline() {
  const rows = new Map(),
    intervals = [];
  let tick = -1,
    at = 0,
    cursor = 0,
    buffer = 65;
  function push(m, now) {
    if (m.tick > tick) {
      if (tick >= 0) {
        intervals.push(now - at);
        if (intervals.length > 60) intervals.shift();
        buffer = delay(intervals);
      }
      at = now;
      tick = m.tick;
    }
    for (const row of m.rows) {
      if (!rows.has(row[0])) rows.set(row[0], []);
      const list = rows.get(row[0]);
      if (list.at(-1)?.tick >= m.tick) continue;
      list.push({ tick: m.tick, row });
      if (list.length > 12) list.shift();
    }
  }
  return {
    push,
    rows,
    get buffer() {
      return buffer;
    },
    cursor(now) {
      cursor = Math.min(tick + 6, Math.max(cursor, tick + (now - at - buffer) * 0.06));
      return cursor;
    },
  };
}
