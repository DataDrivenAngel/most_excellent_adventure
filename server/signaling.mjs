// Run behind a TLS terminator outside localhost. No game state or static files.

import { createHash, createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";

const origins = new Set(
  (process.env.ORIGINS ?? "http://localhost:4173,http://127.0.0.1:4173").split(","),
);
const server = createServer((req, res) => {
  res.writeHead(req.url === "/health" ? 200 : 404);
  res.end();
});
const rooms = new Map(),
  rates = new Map();
const sockets = new WebSocketServer({
  noServer: true,
  maxPayload: 65536,
  perMessageDeflate: false,
});
function allow(key, cap, ms) {
  const now = Date.now();
  let counter = rates.get(key);
  if (!counter || counter.end <= now) {
    counter = { end: now + ms, count: 0 };
    rates.set(key, counter);
  }
  return ++counter.count <= cap;
}
server.on("upgrade", (req, socket, head) => {
  if (!origins.has(req.headers.origin) || req.url !== "/")
    return socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
  if (!allow(req.socket.remoteAddress, 120, 10000))
    return socket.end("HTTP/1.1 429 Too Many Requests\r\n\r\n");
  sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit("connection", ws));
});
function iceServers() {
  const ice = [];
  if (process.env.STUN_URL) ice.push({ urls: process.env.STUN_URL });
  if (process.env.TURN_URL && process.env.TURN_SECRET) {
    const username = `${Math.floor(Date.now() / 1000 + 3600)}:${randomUUID()}`;
    const credential = createHmac("sha1", process.env.TURN_SECRET)
      .update(username)
      .digest("base64");
    ice.push({ urls: process.env.TURN_URL.split(","), username, credential });
  }
  return ice;
}
function send(ws, message) {
  if (ws?.readyState !== 1) return;
  if (ws.bufferedAmount > 1048576) return ws.terminate();
  ws.send(JSON.stringify(message));
}
function register(ws, m) {
  if (m.type === "host" && typeof m.secret === "string" && /^[a-f0-9]{64}$/.test(m.secret)) {
    const digest = createHash("sha256").update(m.secret).digest("hex");
    const code = digest.slice(0, 12).toUpperCase();
    let room = rooms.get(code);
    if (room && room.digest !== digest) return ws.close(4000, "Code conflict");
    if (!room) room = { code, digest, guests: new Map() };
    const old = room.host;
    room.host = ws;
    rooms.set(code, room);
    ws.room = room;
    old?.close();
    send(ws, { type: "room", code, ice: iceServers() });
    return;
  }
  const room = rooms.get(m.code);
  if (m.type !== "join" || room?.host?.readyState !== 1) return ws.close(4004, "Host unavailable");
  ws.room = room;
  room.guests.set(ws.id, ws);
  send(ws, { type: "room", code: room.code, ice: iceServers() });
  send(room.host, { type: "peer", peer: ws.id, ice: iceServers() });
}
function route(ws, m) {
  const { room } = ws;
  const host = room.host === ws;
  if (!host && !room.guests.has(ws.id)) return;
  const dest = host ? room.guests.get(m.peer) : room.host;
  const peer = host ? "host" : ws.id;
  if (m.type === "ice" && typeof m.candidate?.candidate === "string")
    send(dest, { type: "ice", peer, candidate: m.candidate });
  if (m.type === (host ? "offer" : "answer") && typeof m.sdp === "string")
    send(dest, { type: m.type, peer, sdp: m.sdp });
}
sockets.on("connection", (ws) => {
  ws.id = randomUUID();
  const timeout = setTimeout(() => {
    if (!ws.room) ws.terminate();
  }, 5000);
  ws.on("error", () => ws.terminate());
  ws.on("pong", () => {
    ws.waiting = false;
  });
  ws.on("message", (data, binary) => {
    if (binary || !allow(ws.id, ws.room?.host === ws ? 2048 : 120, 1000)) return ws.close(1008);
    try {
      const m = JSON.parse(data);
      if (ws.room) route(ws, m);
      else register(ws, m);
    } catch {
      ws.close(1008);
    }
  });
  ws.on("close", () => {
    clearTimeout(timeout);
    const room = ws.room;
    if (!room) return;
    room.guests.delete(ws.id);
    if (room.host === ws) {
      rooms.delete(room.code);
      for (const guest of room.guests.values()) guest.close();
    }
  });
});
setInterval(() => {
  for (const [key, r] of rates) if (r.end <= Date.now()) rates.delete(key);
  for (const ws of sockets.clients) {
    if (ws.waiting) ws.terminate();
    else {
      ws.waiting = true;
      ws.ping();
    }
  }
}, 15000).unref();
server.listen(Number(process.env.PORT ?? 8787), process.env.HOST ?? "127.0.0.1", () => {
  console.log("Signaling ready", server.address().port);
});
