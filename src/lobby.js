import { client } from "./net/client.js";

const $ = (id) => document.getElementById(id);
const profileKey = "skylark:profile";
function loadProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(profileKey));
    if (
      typeof saved?.id === "string" &&
      /^[a-f0-9]{32}$/.test(saved.id) &&
      typeof saved.name === "string"
    )
      return saved;
  } catch {
    // Storage can be disabled or contain an older profile.
  }
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  return { id, name: "" };
}
function saveProfile(profile) {
  try {
    localStorage.setItem(profileKey, JSON.stringify(profile));
  } catch {
    // Keep the profile in memory when persistence is unavailable.
  }
}
export function lobby({ reset, clear, result }) {
  const panel = $("lobby"),
    address = $("service");
  const profile = loadProfile();
  $("sailor").value = profile.name;
  const invite = new URLSearchParams(location.hash.slice(1)).get("room");
  let voyage,
    hosting = false,
    timer;
  // Configure the public WSS endpoint here for a static deployment.
  address.value = ["localhost", "127.0.0.1"].includes(location.hostname)
    ? "ws://127.0.0.1:8787"
    : "";
  $("connectionSettings").open = !address.value;
  function open() {
    document.exitPointerLock?.();
    clear();
    panel.showModal();
  }
  $("voyage").onclick = open;
  $("sail").onclick = $("closeLobby").onclick = () => panel.close();
  $("notice").onclick = () => {
    $("notice").hidden = true;
  };
  function status(message) {
    $("networkStatus").textContent = message;
    if (panel.open) return;
    $("notice").textContent = message;
    $("notice").hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => {
      $("notice").hidden = true;
    }, 9000);
  }
  function roster(w, id) {
    const players = [...w.players.values()].filter((p) => p.active);
    $("count").textContent = `${players.length} aboard · ${w.ships.size} ships`;
    $("voyage").textContent = `Crew (${players.length})`;
    $("roster").replaceChildren(
      ...players.map((p) => {
        const li = document.createElement("li");
        const helm = w.ships.get(p.crew).pilot === p.id;
        li.textContent = `Ship ${p.crew} · ${p.name}${p.id === id ? " (you)" : ""}${helm ? " · pilot" : ""}`;
        return li;
      }),
    );
  }
  function metrics(m) {
    $("metrics").textContent =
      `${m.path} · ${m.kbps} kb/s up · ${m.rtt} ms RTT · ${m.buffer} ms buffer · ${m.error.toFixed(2)} m correction · ${m.skipped} skipped` +
      (hosting
        ? ` · ${(m.p95 ?? 0).toFixed(1)} ms host p95 · ${m.dropped ?? 0} dropped ticks`
        : "");
  }
  function ended(message) {
    voyage = null;
    hosting = false;
    $("setup").hidden = false;
    $("aboard").hidden = $("crews").hidden = $("leaveVoyage").hidden = true;
    $("voyage").textContent = "Multiplayer";
    $("alert").querySelector(".landscape").textContent = "Game paused";
    reset();
    status(message);
  }
  function ready(code, host) {
    hosting = host;
    $("crews").hidden = true;
    $("aboard").hidden = false;
    $("room").textContent = code;
    $("leaveVoyage").textContent = host ? "End voyage" : "Leave voyage";
    $("alert").querySelector(".landscape").textContent = "Your crew is still sailing";
    status(host ? "Share your invitation to bring others aboard." : "Connected");
    if (!host) panel.close();
  }
  function choose(ships, join) {
    $("crews").hidden = false;
    $("crew").replaceChildren(
      ...ships.map((id) => new Option(`Join ship ${id}`, id)),
      new Option("Start a new crew", "0"),
    );
    $("board").onclick = () => {
      $("crews").hidden = true;
      join(Number($("crew").value));
    };
    status("Choose a ship or start a crew.");
  }
  function start(room) {
    if (voyage) return;
    try {
      const url = new URL(address.value);
      if (
        url.protocol !== "wss:" &&
        !(url.protocol === "ws:" && ["localhost", "127.0.0.1"].includes(url.hostname))
      )
        throw new Error();
      profile.name = $("sailor").value.trim().slice(0, 24);
      saveProfile(profile);
      voyage = client({
        room,
        url: url.href,
        name: profile.name,
        profileId: profile.id,
        roster,
        metrics,
        status,
        choose,
        ready,
        ended,
        result,
      });
      $("setup").hidden = true;
      $("leaveVoyage").hidden = false;
      $("leaveVoyage").textContent = "Cancel";
      status("Contacting matchmaking…");
    } catch {
      $("connectionSettings").open = true;
      status("Enter a trusted wss:// service address or run the local service.");
    }
  }
  $("hostVoyage").onclick = () => start("");
  $("joinVoyage").onclick = () => {
    const room = $("code").value.trim().toUpperCase();
    if (!/^[A-F0-9]{12}$/.test(room)) return status("Enter the 12-character room code.");
    start(room);
  };
  $("leaveVoyage").onclick = () => voyage?.leave();
  $("invite").onclick = async () => {
    const link = new URL(location.href);
    link.hash = `room=${$("room").textContent}`;
    try {
      await navigator.clipboard.writeText(link.href);
      status("Invitation copied.");
    } catch {
      status(link.href);
    }
  };
  document.addEventListener("visibilitychange", () => {
    if (hosting && document.hidden)
      status("Keep this tab active. Your crew relies on this device.");
  });
  if (invite) {
    $("code").value = invite;
    queueMicrotask(open);
  }
  return {
    get online() {
      return voyage;
    },
    get open() {
      return panel.open;
    },
    status,
  };
}
