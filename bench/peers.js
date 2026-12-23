// Drive the real worker, matchmaking and WebRTC without the GPU cost of N scenes.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const count = Number(process.argv[2] ?? 9);
const ships = Number(process.argv[3] ?? Math.ceil(count / 4));
const seconds = Number(process.argv[4] ?? 10);
assert.ok(
  Number.isSafeInteger(count) &&
    count > 0 &&
    Number.isSafeInteger(ships) &&
    ships > 0 &&
    ships <= count,
);
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? "/usr/bin/chromium",
});
const errors = [];
try {
  const tab = await browser.newPage();
  tab.on("console", (m) => console.log(m.text()));
  tab.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  await tab.goto("http://127.0.0.1:4173/bench/peers.html");
  const result = await tab.evaluate(
    async ({ count, ships, seconds, policy, url }) => {
      const { client } = await import("/src/net/client.js");
      const clients = [],
        metrics = [],
        warnings = [],
        failures = [];
      let room;
      const samples = [];
      async function start(i) {
        await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error(`Handshake timeout at ${i}`)), 15000);
          clients.push(
            client({
              storageSlot: i,
              name: `Sailor ${i}`,
              url,
              room,
              policy,
              status(m) {
                if (m.includes("players aboard")) warnings.push(i);
              },
              choose(ids, join) {
                join(i < ships ? 0 : ids[i % ids.length]);
              },
              roster() {},
              ready(code) {
                room = code;
                clearTimeout(timeout);
                resolve();
              },
              metrics(m) {
                metrics[i] = m;
                if (!i) samples.push(m);
              },
              ended(m) {
                failures.push(m);
                reject(new Error(m));
              },
              result() {},
            }),
          );
        });
      }
      let turns = 0;
      const timer = setInterval(() => {
        for (const c of clients) {
          const state = c.render(performance.now());
          if (state) c.input({ x: Math.sin(turns / 15) * 0.3, steer: 0.1, thrust: 0.1 }, 0);
        }
        turns++;
      }, 1000 / 60);
      for (let i = 0; i < ships; i++) await start(i);
      for (let i = ships; i < count; i += 6)
        await Promise.all(Array.from({ length: Math.min(6, count - i) }, (_, j) => start(i + j)));
      for (let i = 0; i < ships; i++) clients[i].action("take");
      await new Promise((r) => setTimeout(r, seconds * 1000));
      clearInterval(timer);
      const active = clients.filter(
        (c) =>
          c.render(performance.now()) &&
          [...c.world.players.values()].filter((p) => p.active).length === count &&
          c.world.ships.size === ships,
      ).length;
      const peaks = {};
      for (const field of ["kbps", "p95", "p99", "error"])
        peaks[field] = Math.max(0, ...samples.map((m) => m[field] ?? 0));
      return { active, warnings: warnings.length, host: metrics[0], peaks, failures, turns };
    },
    {
      count,
      ships,
      seconds,
      policy: process.env.ICE_POLICY,
      url: process.env.SIGNAL_URL ?? "ws://127.0.0.1:8787",
    },
  );
  console.log({ count, ships, seconds, ...result });
  assert.deepEqual(errors, []);
  assert.deepEqual(result.failures, []);
  assert.equal(result.active, count);
  assert.equal(result.warnings, 2 * Math.max(0, count - 8));
} finally {
  await browser.close();
}
