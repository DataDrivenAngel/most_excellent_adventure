// Headless sim benchmark. Run with `npm run bench`.
// Times src/sim.js step() per tick in three scenarios and prints a JSON report.
//   --ticks N      ticks per scenario (default 20000)
//   --warmup N     untimed warm-up ticks (default 2000)
//   --out FILE     also write the report to FILE
// Timings depend on the machine. Compare reports only from the same host and Node version.
import { writeFileSync } from "node:fs";
import os from "node:os";
import { performance } from "node:perf_hooks";
import { createState, step, toggleHelm } from "../src/sim.js";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const ticks = Number(opt("ticks", 20000));
const warmup = Number(opt("warmup", 2000));
const out = opt("out", null);

const scenarios = {
  // Standing on the deck of the hovering ship.
  idle: () => createState(),
  // Walking in a circle with periodic jumps.
  walk: () => createState(),
  // At the helm, thrusting, steering in slow sweeps and climbing.
  fly: () => {
    const state = createState();
    toggleHelm(state);
    return state;
  },
};

const inputs = {
  idle: () => ({}),
  walk: (i) => ({
    x: Math.cos(i / 90),
    z: Math.sin(i / 90),
    jump: i % 120 === 0,
  }),
  fly: (i) => ({
    thrust: 1,
    steer: Math.sin(i / 300),
    lift: Math.sin(i / 500),
  }),
};

function percentile(sorted, p) {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

function run(name) {
  const state = scenarios[name]();
  const input = inputs[name];
  for (let i = 0; i < warmup; i++) step(state, input(i));
  const samples = new Float64Array(ticks);
  const start = performance.now();
  for (let i = 0; i < ticks; i++) {
    const t0 = performance.now();
    step(state, input(i));
    samples[i] = performance.now() - t0;
  }
  const total = performance.now() - start;
  const sorted = Float64Array.from(samples).sort();
  const round = (v) => Math.round(v * 1e5) / 1e5;
  return {
    ticks,
    ticksPerSecond: Math.round(ticks / (total / 1000)),
    meanMs: round(total / ticks),
    p50Ms: round(percentile(sorted, 0.5)),
    p95Ms: round(percentile(sorted, 0.95)),
    p99Ms: round(percentile(sorted, 0.99)),
    maxMs: round(sorted[sorted.length - 1]),
    // A 60 Hz tick has a 16.67 ms frame budget. This is the share the sim uses at the mean.
    budgetShare60Hz: round(total / ticks / (1000 / 60)),
  };
}

const report = {
  node: process.version,
  platform: `${process.platform}-${process.arch}`,
  cpu: os.cpus()[0]?.model ?? "unknown",
  date: new Date().toISOString(),
  warmup,
  scenarios: Object.fromEntries(Object.keys(scenarios).map((name) => [name, run(name)])),
};

const json = JSON.stringify(report, null, 2);
console.log(json);
if (out) writeFileSync(out, `${json}\n`);
