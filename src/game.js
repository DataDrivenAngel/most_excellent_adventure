import * as T from "../vendor/three.module.min.js";
import { gates, guidance, radius } from "./course.js";
import { aviator, makeShip } from "./ship.js";
import { anchor, attach, chest, createState, DT, step, toggleHelm } from "./sim.js";
import { sky } from "./sky.js";

const $ = (id) => document.getElementById(id);
const canvas = document.querySelector("canvas");
const renderer = new T.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(43, 1, 0.1, 500);
const scenery = new T.Group();
scene.add(scenery);
const dome = sky(scene, scenery);
const sun = new T.DirectionalLight(0xffecbe, 2.35);
const lightOffset = new T.Vector3(-5, 12, 9);
scene.add(sun.target);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -9, right: 9, bottom: -9, top: 9 });
sun.shadow.normalBias = 0.035;
scene.add(sun, new T.HemisphereLight(0xfffaff, 0xb8b5ce, 1.86));
const { boat, rotors } = makeShip();
const pilot = aviator();
const ring = new T.Group();
for (let i = 0; i < 12; i++) {
  const band = new T.Mesh(
    new T.TorusGeometry(radius, 0.31, 6, 8, Math.PI / 6),
    new T.MeshBasicMaterial({ color: i % 3 === 0 ? 0xfff6cb : 0xff990e }),
  );
  band.rotation.z = (i * Math.PI) / 6;
  ring.add(band);
}
ring.rotation.y = Math.PI / 2;
scene.add(ring);
const line = new T.Line(
  new T.BufferGeometry().setAttribute(
    "position",
    new T.BufferAttribute(new Float32Array(13 * 3), 3),
  ),
  new T.LineBasicMaterial({ color: 0x28252c }),
);
line.frustumCulled = false;
scene.add(boat, pilot, line);

let state = createState(),
  paused = false;
let yaw = -0.45,
  pitch = 0.178,
  distance = 21;
const keys = new Set();
const target = new T.Vector3();
let drag;
let chase = 0;
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setSize(innerWidth, innerHeight);
}
window.addEventListener("resize", resize);
resize();

function reset() {
  state = createState();
  yaw = -0.45;
  pitch = 0.178;
  distance = 21;
  chase = 0;
  pause(false);
}
function pause(value) {
  paused = value;
  keys.clear();
  $("alert").hidden = !paused;
  $("pause").setAttribute("aria-label", paused ? "Resume" : "Pause");
  $("pause").title = paused ? "Resume (Esc)" : "Pause (Esc)";
  $("pause").firstElementChild.firstElementChild.setAttribute(
    "d",
    paused ? "M8 6L17 12L8 18Z" : "M8 5v14 M16 5v14",
  );
}
function toggleRope() {
  if (paused) return;
  if (state.player.rope) state.player.rope = null;
  else attach(state);
}
$("reset").onclick = reset;
$("pause").onclick = () => pause(!paused);
$("marker").onclick = toggleRope;
window.addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === "Escape") pause(!paused);
  if (e.code === "KeyR") reset();
  if (paused) return;
  if (e.code === "Space") e.preventDefault();
  if (e.code === "KeyE") {
    toggleHelm(state);
    chase = state.piloting ? 0.8 : 0;
  }
  if (e.code === "KeyF") toggleRope();
  keys.add(e.code);
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
window.addEventListener("blur", () => keys.clear());
canvas.onpointerdown = (e) => {
  chase = 0;
  canvas.setPointerCapture(e.pointerId);
  drag = [e.clientX, e.clientY];
};
canvas.onlostpointercapture = () => {
  drag = null;
};
canvas.onpointermove = (e) => {
  if (!drag) return;
  yaw -= (e.clientX - drag[0]) * 0.006;
  pitch = T.MathUtils.clamp(pitch + (e.clientY - drag[1]) * 0.005, -0.65, 1.3);
  drag = [e.clientX, e.clientY];
};
canvas.onwheel = (e) => {
  distance = T.MathUtils.clamp(distance + 0.012 * e.deltaY, 9, 35);
};

function update() {
  const x = keys.has("KeyD") - keys.has("KeyA");
  const z = keys.has("KeyS") - keys.has("KeyW");
  if (state.piloting) {
    const previous = state.ship.yaw;
    step(state, { thrust: -z, steer: x, lift: keys.has("Space") - keys.has("KeyQ") });
    yaw += state.ship.yaw - previous;
    if (chase > 0) {
      const delta = state.ship.yaw - 1.32 - yaw;
      yaw += Math.atan2(Math.sin(delta), Math.cos(delta)) * 0.12;
      pitch += (0.35 - pitch) * 0.12;
      chase -= DT;
    }
    return;
  }
  step(state, {
    x: x * Math.cos(yaw) + z * Math.sin(yaw),
    z: z * Math.cos(yaw) - x * Math.sin(yaw),
    jump: keys.delete("Space"),
    reel: keys.has("KeyE") - keys.has("KeyQ"),
  });
}

function render() {
  const { ship, player: p } = state;
  boat.position.copy(ship.pos);
  boat.rotation.y = ship.yaw;
  sun.position.copy(ship.pos).add(lightOffset);
  sun.target.position.copy(ship.pos);
  // Distant scenery stays at the horizon. Only nearby objects use full world scale.
  scenery.position.copy(ship.pos);
  scenery.position.x -= 10 * Math.sin(ship.pos.x / 38);
  scenery.position.z -= 10 * Math.sin(ship.pos.z / 38);
  scenery.position.y *= 0.5;
  for (const rotor of rotors) rotor.rotation.x = state.time * 4;
  pilot.position.copy(p.pos);
  pilot.rotation.y = p.facing;
  const gate = gates[state.passed];
  ring.visible = state.piloting && !!gate;
  if (ring.visible) ring.position.set(gate.x, gate.y + 2.4, gate.z);
  $("guide").hidden = !state.piloting;
  if (state.piloting) $("guide").textContent = guidance(ship, state.passed);
  target.copy(ship.pos).lerp(p.pos, 0.14);
  target.y += 2.4 + Math.min(0, p.pos.y - ship.pos.y) * 0.38;
  if (state.piloting) target.y += 0.55;
  camera.position.set(
    Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(yaw) * Math.cos(pitch),
  );
  camera.position
    .multiplyScalar((distance + (state.piloting ? 3 : 0)) * Math.max(1, 1.03 / camera.aspect))
    .add(target);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  dome.position.copy(camera.position);
  const point = anchor(ship);
  line.visible = !!p.rope;
  if (p.rope) {
    const positions = line.geometry.attributes.position;
    const end = p.pos.clone();
    end.y += chest;
    const sag = Math.max(0, p.rope.length - end.distanceTo(point)) * 0.5;
    for (let i = 0; i < positions.count; i++) {
      const t = i / (positions.count - 1);
      const pt = point.clone().lerp(end, t);
      positions.setXYZ(i, pt.x, pt.y - 4 * t * (1 - t) * sag, pt.z);
    }
    positions.needsUpdate = true;
  }
  const projected = point.project(camera);
  const marker = $("marker");
  marker.hidden = state.piloting || Math.abs(projected.z) > 1;
  marker.style.left = `${(projected.x + 1) * 50}%`;
  marker.style.top = `${(1 - projected.y) * 50}%`;
  $("flight").hidden = !state.piloting;
  $("foot").hidden = state.piloting;
  $("helm").hidden = !!p.rope || !p.grounded;
  $("jump").hidden = !!p.rope;
  $("reel").hidden = !p.rope;
  $("length").textContent = p.rope ? ` · ${p.rope.length.toFixed(1)} m` : "";
  $("action").textContent = p.rope ? "Release" : "Grapple";
  $("status").textContent = p.rope ? "Tethered" : p.grounded ? "On deck" : "In air";
  if (state.piloting) {
    $("status").textContent = "At helm";
    $("length").textContent = ` · ${Math.hypot(ship.vel.x, ship.vel.z).toFixed(1)} m/s`;
  }
  renderer.render(scene, camera);
}
let last = performance.now(),
  accumulator = 0;
function frame(now) {
  if (!paused) accumulator += Math.min((now - last) / 1000, 0.1);
  last = now;
  while (accumulator >= DT) {
    update();
    accumulator -= DT;
  }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
