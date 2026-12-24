import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import WebSocket from "ws";

test(
  "signaling enforces Origin, scopes answers and allows shared-address joins",
  { timeout: 10000 },
  async (t) => {
    const processServer = spawn(process.execPath, ["server/signaling.mjs"], {
      env: {
        TURN_URL: "turn:relay.invalid",
        TURN_SECRET: "fixture",
        PORT: "0",
        ORIGINS: "http://localhost:4173",
      },
    });
    t.after(() => processServer.kill());
    const [banner] = await once(processServer.stdout, "data");
    const port = Number(banner.toString().trim().split(" ").at(-1));
    assert.ok(port);
    const url = `ws://127.0.0.1:${port}`;
    const bad = new WebSocket(url, { origin: "http://other.invalid" });
    const [error] = await once(bad, "error");
    assert.match(error.message, /403/);
    const next = async (ws) => JSON.parse((await once(ws, "message"))[0]);
    async function connect(msg) {
      const ws = new WebSocket(url, { origin: "http://localhost:4173" });
      t.after(() => ws.terminate());
      await once(ws, "open");
      ws.send(JSON.stringify(msg));
      const room = await next(ws);
      assert.equal(room.type, "room");
      return { ws, code: room.code, ice: room.ice };
    }
    const a = await connect({ type: "host", secret: "a".repeat(64) });
    const b = await connect({ type: "host", secret: "b".repeat(64) });
    assert.notEqual(a.code, b.code);
    for (let i = 0; i < 10; i++) {
      const request = next(a.ws);
      const g = await connect({ type: "join", code: a.code });
      const { peer, ice } = await request;
      assert.ok(ice[0].credential);
      assert.notEqual(ice[0].username, a.ice[0].username);
      assert.notEqual(ice[0].username, g.ice[0].username);
      b.ws.send(JSON.stringify({ type: "offer", peer, sdp: "foreign" }));
      const offer = next(g.ws);
      a.ws.send(JSON.stringify({ type: "offer", peer, sdp: "ours" }));
      assert.deepEqual(await offer, { type: "offer", peer: "host", sdp: "ours" });
      const response = next(a.ws);
      g.ws.send(JSON.stringify({ type: "answer", peer: "injected", sdp: "answer" }));
      assert.deepEqual(await response, { type: "answer", peer, sdp: "answer" });
    }
    const health = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(health.status, 200);
    assert.equal(await health.text(), "");
  },
);
