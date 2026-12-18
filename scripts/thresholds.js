export const limits = { cyclomatic: 30, cognitive: 40 };

/** @typedef {keyof typeof limits} Metric */

/**
 * @param {Metric} metric
 * @param {number} score
 * @param {number} [previous]
 * @param {number} [approvedMax]
 */
export function blocks(metric, score, previous = 0, approvedMax = 0) {
  return score > limits[metric] && score > previous && score > approvedMax;
}

/**
 * @param {{metric: Metric, key: string, score: number}[]} rows
 * @param {{entries: unknown[], modules: number}} policy
 */
export function totals(rows, { entries, modules }) {
  const high = new Set(),
    all = new Set();
  for (const { metric, key, score } of rows) {
    const name = key.slice(metric.length + 1);
    all.add(name);
    if (score > limits[metric]) high.add(name);
  }
  /** @param {Metric} metric */
  const peak = (metric) =>
    Math.max(0, ...rows.filter((r) => r.metric === metric).map((r) => r.score));
  return {
    "High-complexity functions": high.size,
    "Moderate-complexity functions": all.size - high.size,
    "Peak flagged cyclomatic score": peak("cyclomatic"),
    "Peak flagged cognitive score": peak("cognitive"),
    "Registered exceptions": entries.length,
    "Explicit checkJs modules": modules,
  };
}
