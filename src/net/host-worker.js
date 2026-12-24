import { session } from "./session.js";

const validator = new Worker(new URL("./validate-worker.js", import.meta.url), { type: "module" });
let job = 0;
const pending = new Map();
function validate(layout, done) {
  pending.set(++job, done);
  validator.postMessage({ job, layout });
}
validator.onmessage = ({ data }) => {
  pending.get(data.job)?.(data.parts);
  pending.delete(data.job);
};
const game = session((id, message) => {
  self.postMessage({ id, message }, message instanceof ArrayBuffer ? [message] : []);
}, validate);
self.onmessage = ({ data: { id, message } }) => {
  if (message === null) game.disconnect(id);
  else game.receive(id, message);
};
let previous = performance.now(),
  acc = 0,
  dropped = 0;
const times = [];
setInterval(() => {
  const now = performance.now();
  const elapsed = now - previous;
  if (elapsed > 500) game.stall();
  previous = now;
  acc += elapsed * 0.06;
  if (acc > 5) {
    dropped += Math.floor(acc) - 5;
    acc = 5;
  }
  while (acc >= 1) {
    const t = performance.now();
    game.tick();
    times.push(performance.now() - t);
    acc--;
  }
}, 5);
setInterval(() => {
  times.sort((a, b) => a - b);
  self.postMessage({
    id: "host",
    message: {
      type: "perf",
      p95: times[Math.floor(times.length * 0.95)] ?? 0,
      p99: times[Math.floor(times.length * 0.99)] ?? 0,
      dropped,
    },
  });
  times.length = 0;
}, 1000);
