import { connectPeer } from "./rtc.js";

// The local player follows the same command path as a guest. Signaling may
// disappear after ICE without affecting the worker or existing channels.
export function transport({ url, room, receive, status, opened, ended, policy }) {
  const host = !room;
  const links = new Map();
  const stats = { bytes: 0, skipped: 0, path: host ? "Host" : "Connecting" };
  const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  const worker = host
    ? new Worker(new URL("./host-worker.js", import.meta.url), { type: "module" })
    : null;
  let socket,
    closed = false,
    ice = [],
    retry,
    deadline,
    started = false;
  const route = (id, message) => worker.postMessage({ id, message });
  if (host) {
    worker.onmessage = ({ data: { id, message } }) => {
      if (id === "host") receive(message);
      else links.get(id)?.write(message);
    };
    worker.onerror = () => ended("Simulation stopped. Start a new voyage.");
  }
  function send(m) {
    if (host) route("host", m);
    else links.get("host")?.write(m);
  }
  function lost() {
    if (closed || host) return;
    status("Reconnecting to host…");
    if (!deadline)
      deadline = setTimeout(
        () => ended("Host unavailable. Check the invite or try a TURN relay."),
        30000,
      );
    socket?.close();
    reconnect();
  }
  function peer(id, servers) {
    const link = connectPeer(
      host,
      servers,
      (m) => {
        if (socket.readyState === 1) socket.send(JSON.stringify({ ...m, peer: id }));
      },
      {
        policy,
        receive: (m) => (host ? route(id, m) : receive(m)),
        open: () => {
          if (!host) {
            clearTimeout(deadline);
            deadline = null;
            opened(room);
          }
        },
        close: () => {
          links.delete(id);
          if (host) route(id, null);
          else lost();
        },
      },
      stats,
    );
    links.set(id, link);
    return link;
  }
  function reconnect() {
    if (closed || retry || (!host && links.size)) return;
    retry = setTimeout(() => {
      retry = null;
      start();
    }, 1500);
  }
  function start() {
    if (closed) return;
    const ws = new WebSocket(url);
    const timeout = setTimeout(() => {
      if (ws.readyState === 0) ws.close();
    }, 10000);
    ws.addEventListener("open", () => clearTimeout(timeout));
    socket = ws;
    ws.onopen = () =>
      ws.send(JSON.stringify(host ? { type: "host", secret } : { type: "join", code: room }));
    ws.onmessage = ({ data }) => {
      if (socket !== ws || closed) return;
      const m = JSON.parse(data);
      if (m.type === "room") {
        ice = m.ice;
        if (host && !started) {
          started = true;
          opened(m.code);
        } else if (host) status("Matchmaking restored.");
        else status("Connecting to host…");
        return;
      }
      if (!links.has(m.peer) && m.type !== (host ? "peer" : "offer")) return;
      const link = links.get(m.peer) ?? peer(m.peer, m.ice ?? ice);
      link.accept(m).catch(link.close);
    };
    ws.onclose = () => {
      if (closed || socket !== ws) return;
      if (!started && !links.size && !deadline)
        return ended("Cannot reach host or matchmaking. Check the code and service address.");
      if (host) {
        status("Matchmaking offline. Sailing continues.");
        reconnect();
      } else if (!links.size) lost();
    };
  }
  start();
  return {
    host,
    stats,
    send,
    close() {
      closed = true;
      clearTimeout(deadline);
      clearTimeout(retry);
      socket.close();
      for (const link of links.values()) link.close();
      worker?.terminate();
    },
  };
}
