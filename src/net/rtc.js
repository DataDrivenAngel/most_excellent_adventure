// Ordered JSON frames for control, small independent datagrams for motion.
// A blocked receiver can only build a backlog on its own connection.
function channels(pc, host, receive, onOpen, stats) {
  const control = pc.createDataChannel("control", { negotiated: true, id: 0 });
  const motion = pc.createDataChannel("motion", {
    negotiated: true,
    id: 1,
    ordered: false,
    maxRetransmits: 0,
  });
  motion.binaryType = "arraybuffer";
  const queue = [];
  let buffer = "",
    since = performance.now(),
    messages = 0;
  function drain() {
    while (control.readyState === "open" && control.bufferedAmount < 65536 && queue.length) {
      const part = queue.shift();
      control.send(part);
      stats.bytes += part.length;
    }
  }
  control.bufferedAmountLowThreshold = 16384;
  control.onbufferedamountlow = drain;
  control.onopen = onOpen;
  function allowed() {
    if (performance.now() - since > 1000) {
      since = performance.now();
      messages = 0;
    }
    if (!host || ++messages <= 240) return true;
    control.close();
    return false;
  }
  function parse(value, fast) {
    if (!allowed()) return;
    try {
      const m = JSON.parse(value);
      if (!m || typeof m.type !== "string") return;
      if (fast !== (m.type === "input")) return;
      if (
        host &&
        !["input", "action", "ping", "join", "hello", "ready", "stored", "resync"].includes(m.type)
      )
        return;
      receive(m);
    } catch {
      control.close();
    }
  }
  control.onmessage = ({ data }) => {
    if (typeof data !== "string" || data.length > 16384) return control.close();
    buffer += data.slice(1);
    if (buffer.length > 65536) return control.close();
    if (data[0] === "!") {
      parse(buffer, false);
      buffer = "";
    }
  };
  motion.onmessage = ({ data }) => {
    if (host && typeof data === "string" && data.length <= 4096) parse(data, true);
    if (!host && data instanceof ArrayBuffer) receive(data);
  };
  function write(m) {
    if (m instanceof ArrayBuffer || m.type === "input") {
      if (motion.readyState !== "open" || motion.bufferedAmount > 65536) {
        stats.skipped++;
        return;
      }
      const data = m instanceof ArrayBuffer ? m : JSON.stringify(m);
      motion.send(data);
      stats.bytes += data.byteLength ?? data.length;
      return;
    }
    const data = JSON.stringify(m);
    const size = Math.min(3000, Math.floor((pc.sctp?.maxMessageSize || 65536) / 4) - 1);
    if (size < 1 || data.length > 65536 || queue.length > 340) return control.close();
    for (let i = 0; i < data.length; i += size)
      queue.push((i + size >= data.length ? "!" : "+") + data.slice(i, i + size));
    drain();
  }
  return { control, write };
}

export function connectPeer(host, servers, signal, callbacks, stats) {
  const pc = new RTCPeerConnection({
    iceServers: servers,
    iceTransportPolicy: callbacks.policy ?? "all",
  });
  const { control, write } = channels(pc, host, callbacks.receive, callbacks.open, stats);
  let closed = false,
    timer;
  const pending = [];
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    pc.close();
    callbacks.close();
  }
  timer = setTimeout(close, 20000);
  control.onclose = close;
  pc.onicecandidate = ({ candidate }) => {
    if (candidate) signal({ type: "ice", candidate });
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed") close();
    if (pc.connectionState === "disconnected") {
      clearTimeout(timer);
      timer = setTimeout(close, 5000);
    }
    if (pc.connectionState === "connected") {
      clearTimeout(timer);
      const pair = pc.sctp?.transport?.iceTransport?.getSelectedCandidatePair?.();
      stats.path =
        pair?.local.type === "relay" || pair?.remote.type === "relay" ? "TURN" : "WebRTC";
    }
  };
  async function describe(desc) {
    await pc.setLocalDescription(desc);
    signal({ type: desc.type, sdp: pc.localDescription.sdp });
  }
  async function accept(m) {
    if (m.type === "peer") return describe(await pc.createOffer());
    if (m.type === "ice") {
      if (!pc.remoteDescription) return pending.push(m.candidate);
      return pc.addIceCandidate(m.candidate);
    }
    await pc.setRemoteDescription(m);
    for (const candidate of pending.splice(0)) await pc.addIceCandidate(candidate);
    if (!host) await describe(await pc.createAnswer());
  }
  return { write, close, accept };
}
