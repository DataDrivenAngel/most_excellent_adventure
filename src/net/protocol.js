export const VERSION = "skylark-1.range-2";
export const WARN_ABOVE_PLAYERS = 8;
export const warning = (count) =>
  count > WARN_ABOVE_PLAYERS
    ? `${count} players aboard. Above 8 players, the host’s connection or device may struggle. You can keep playing.`
    : "";

// Each datagram is independently useful. Split only between records. An
// exact tick and input acknowledgment precede the variable list of poses.
export function* packets(tick, ack, epoch, rows) {
  let data = [];
  function pack() {
    const packet = new ArrayBuffer(20 + data.length * 4);
    new Float64Array(packet, 0, 2).set([tick, ack]);
    new Uint32Array(packet, 16, 1)[0] = epoch;
    new Float32Array(packet, 20).set(data);
    return packet;
  }
  for (const row of rows) {
    if (data.length + row.length > 250) {
      yield pack();
      data = [];
    }
    data.push(...row);
  }
  if (data.length) yield pack();
}
export function unpack(packet) {
  if (
    !(packet instanceof ArrayBuffer) ||
    packet.byteLength < 20 ||
    packet.byteLength > 1024 ||
    packet.byteLength % 4
  )
    return;
  const [tick, ack] = new Float64Array(packet, 0, 2);
  const epoch = new Uint32Array(packet, 16, 1)[0];
  const data = new Float32Array(packet, 20),
    rows = [];
  if (!Number.isSafeInteger(tick) || !Number.isSafeInteger(ack) || !data.every(Number.isFinite))
    return;
  for (let i = 0; i < data.length; ) {
    const end = i + (data[i] > 0 ? 20 : 16);
    if (end > data.length) return;
    rows.push(data.subarray(i, end));
    i = end;
  }
  return { tick, ack, epoch, rows };
}
