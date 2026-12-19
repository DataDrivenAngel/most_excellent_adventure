import * as T from "../vendor/three.module.min.js";
import { MAX_STRETCH, mastWindsockPose, REST_STRETCH, SOCK_MOUNT } from "./windsock.js";

// A flexible mast pennant and filtered wind noise share the same gusts.
export function makeWind(boat) {
  const fabric = new T.PlaneGeometry(1, 1, 16, 1);
  const flag = new T.Mesh(
    fabric,
    new T.MeshStandardMaterial({ color: 0xe63622, side: T.DoubleSide }),
  );
  flag.position.set(0, 7.12, 0);
  flag.frustumCulled = false;
  boat.add(flag);
  flag.raycast = () => {};
  // A windsock on the mast shows the wind: it turns downwind and stretches with
  // strength. The pose maths live in windsock.js so they can be unit-tested.
  const sockGeo = new T.ConeGeometry(0.2, 1, 12, 1, true);
  sockGeo.translate(0, 0.5, 0); // base at the pivot, apex at +Y
  sockGeo.rotateZ(-Math.PI / 2); // lay it along +X so it points downwind
  const sock = new T.Mesh(
    sockGeo,
    new T.MeshStandardMaterial({ color: 0xffd34d, side: T.DoubleSide, roughness: 0.7 }),
  );
  sock.frustumCulled = false;
  sock.raycast = () => {};
  const sockPivot = new T.Group();
  sockPivot.position.set(SOCK_MOUNT.x, SOCK_MOUNT.y, SOCK_MOUNT.z);
  sockPivot.add(sock);
  boat.add(sockPivot);
  let audio,
    gain,
    filter,
    muted = false;
  function start() {
    if (!window.AudioContext || audio) return;
    audio = new AudioContext();
    const noise = audio.createBuffer(1, audio.sampleRate * 3, audio.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const source = audio.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    filter = audio.createBiquadFilter();
    filter.type = "lowpass";
    gain = audio.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(audio.destination);
    source.start();
  }
  window.addEventListener("pointerdown", start, { once: true });
  const audioButton = document.getElementById("audio");
  function toggleSound() {
    muted = !muted;
    const label = muted ? "Unmute wind" : "Mute wind";
    audioButton.setAttribute("aria-label", label);
    audioButton.title = `${label} (M)`;
    audioButton.setAttribute("aria-pressed", String(muted));
  }
  audioButton.onclick = toggleSound;
  window.addEventListener("keydown", (e) => {
    start();
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === "KeyM" && !e.repeat) toggleSound();
  });
  return ({ ship, player, time }, paused, parts = ship.parts) => {
    flag.visible = parts.hull.type === "hull";
    const gust = 1 + 0.16 * Math.sin(time * 2.3) + 0.09 * Math.sin(time * 4.1);
    const pos = fabric.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = (i % 17) / 16;
      const wave = t * Math.sin(8 * t - time * 6);
      const tip = i % 17 === 16 ? 0.17 : 0.32;
      pos.setXYZ(
        i,
        -2.65 * t,
        (i < 17 ? tip : -tip) + wave * 0.11 + t * Math.min(0.25, ship.vel.length() * 0.025),
        wave * 0.31 * gust + t * t * ship.turn * 0.55,
      );
    }
    pos.needsUpdate = true;
    fabric.computeVertexNormals();
    // Point the windsock down the apparent wind at its mount and scale it by
    // strength. The pose is in the ship's frame, like the pivot inside the boat.
    sockPivot.visible = flag.visible;
    const pose = mastWindsockPose(ship);
    const lift = pose.stretch - REST_STRETCH;
    // three.js rotation.y turns +X toward -Z, so negate the atan2(z, x) heading.
    // A faint flutter, scaled by strength, keeps it alive without wind noise.
    sockPivot.rotation.y = -pose.angle + 0.04 * lift * Math.sin(time * 3);
    sock.scale.x = pose.stretch * (1 + 0.05 * lift * Math.sin(time * 5));
    const t = lift / (MAX_STRETCH - REST_STRETCH);
    sock.material.color.setRGB(0.3 + 0.7 * t, 0.72 - 0.4 * t, 0.85 - 0.7 * t);
    if (!gain) return;
    const rush = Math.min(1, player.vel.length() / 20);
    const silent = muted || paused || document.hidden;
    gain.gain.setTargetAtTime(
      silent ? 0 : (0.014 + 0.24 * rush * rush) * gust,
      audio.currentTime,
      0.09,
    );
    filter.frequency.setTargetAtTime(360 + 1150 * rush * gust, audio.currentTime, 0.12);
  };
}
