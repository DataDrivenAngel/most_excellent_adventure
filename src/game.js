import * as T from "../vendor/three.module.min.js";
import { WIND } from "./aero.js";
import { blueprint } from "./blueprint.js";
import { BUOY } from "./buoy.js";
import { makeBuoyView } from "./buoy-view.js";
import { makeDebrisView } from "./debris-view.js";
import { founderLabel } from "./founder.js";
import { formatHold, gaugeFill } from "./gauges.js";
import { grappleCandidates, isTargetValid } from "./grapple-candidates.js";
import { grappleAction, loadGrappleMode, markerTap } from "./grapple-controls.js";
import { makeGrappleView, ropeAnchor } from "./grapple-view.js";
import { makeHands } from "./hands.js";
import { formatVerticalSpeed, headingToCompass } from "./hud-format.js";
import { catalog, healthOf } from "./hull.js";
import { impactLabel } from "./impact-label.js";
import { lobby } from "./lobby.js";
import { mooringButton, mooringPrompt } from "./moor-prompt.js";
import { makeMooringView } from "./mooring-view.js";
import { repairPart } from "./parts.js";
import { makePilot } from "./pilot.js";
import { refit } from "./refit.js";
import { addRuins, inscriptionAt } from "./ruins.js";
import { leeway, speedMadeGood } from "./sail-trials.js";
import { makeShip } from "./ship.js";
import {
  anchor,
  atDock,
  attach,
  chest,
  climbLadder,
  createState,
  DT,
  grabLedge,
  install,
  moor,
  mooringCheck,
  nearbyLadder,
  nearbyLedge,
  reefSail,
  setAltitudeTarget,
  step,
  toggleHelm,
  trimSail,
  unmoor,
} from "./sim.js";
import { sky } from "./sky.js";
import { chooseTarget } from "./targeting.js";
import { setupTouch } from "./touch.js";
import { formatTrial } from "./trial-format.js";
import { makeWind } from "./wind.js";
import { worldView } from "./world-view.js";

const $ = (id) => document.getElementById(id);
const canvas = document.querySelector("canvas");
const renderer = new T.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(74, 1, 0.035, 500);
scene.add(camera);
const gloves = new T.Group();
camera.add(gloves);
const hands = makeHands(gloves, camera);
const pilot = makePilot(scene);
let thirdPerson = true;
const boom = new T.Raycaster();
const scenery = new T.Group();
scene.add(scenery);
const land = new T.Group();
scene.add(land);
const updateSky = sky(scene, scenery, land);
addRuins(land);
const aim = new T.Raycaster();
const center = new T.Vector2();
const sun = new T.DirectionalLight(0xffe7bb, 2.25);
const lightOffset = new T.Vector3(12, 7, 8);
scene.add(sun.target);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -9, right: 9, bottom: -9, top: 9 });
sun.shadow.normalBias = 0.035;
scene.add(sun, new T.HemisphereLight(0xd5edff, 0xffdbc5, 1.68));
const { boat, updateParts, wheel, gull, lamp } = makeShip();
const debrisView = makeDebrisView(scene);
const mooringView = makeMooringView(scene);
const grappleView = makeGrappleView(scene);

const drawOthers = worldView(scene);
let takeAfterBuild = false,
  submitted = false,
  targetShip;
const yard = refit((draftState, parts, replace, repair) => {
  if (!room.online) return install(draftState, parts, replace);
  submitted = true;
  room.online.action("build", {
    layout: blueprint(parts),
    replace,
    repair,
    take: takeAfterBuild,
    revision: draftState.ship.revision,
  });
});
const wind = makeWind(boat);
const touchScreen = matchMedia("(pointer: coarse)");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let lean = 0,
  dip = 0;
const up = new T.Vector3(0, 1, 0);
scene.add(boat);

// A fixed navigation buoy to sail toward; the helm HUD shows leeway and the
// speed made good along the bearing to it.
scene.add(makeBuoyView());

// A steady ambient breeze so the sail is live in-game (the windsock reads it).
function ambientWind(s) {
  s.ship.wind.set(WIND.x, 0, WIND.z);
}
let state = createState(),
  paused = false;
ambientWind(state);
// Berth the starter at the home dock on spawn. The ambient breeze fills the
// sail, so an unpiloted ship would otherwise drift downwind and be lost while
// the player is ashore. Spawn sits inside the home dock, so moor() succeeds.
moor(state);
const forward = -Math.PI / 2;
let yaw = forward - 0.09,
  pitch = -0.23;
const keys = new Set();
let drag;
let jump = false;
let baseFov;
function resize() {
  camera.aspect = innerWidth / innerHeight;
  baseFov = camera.aspect < 1 ? 92 : 74;
  camera.fov = baseFov;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setSize(innerWidth, innerHeight);
}
window.addEventListener("resize", resize);
resize();

const room = lobby({
  reset,
  clear: () => {
    keys.clear();
    jump = false;
    releaseButtons();
  },
  result(m) {
    if (!m.ok) {
      room.status(
        m.kind === "build"
          ? "Refit rejected. Reopen Shipyard for the latest design."
          : `Could not ${m.kind} here.`,
      );
      return;
    }
    if (m.kind === "edit" && !yard.dialog.open) yard.show(state);
  },
});
yard.dialog.addEventListener("close", () => {
  if (!submitted) room.online?.action("cancel");
  submitted = takeAfterBuild = false;
});
function reset() {
  if (room.online) return room.online.action("recover");
  if (yard.dialog.open) yard.dialog.close();
  state = createState();
  ambientWind(state);
  moor(state); // respawn berthed, so the ship does not drift off before the player takes the helm
  lean = dip = 0;
  camera.fov = baseFov;
  yaw = forward - 0.09;
  pitch = -0.23;
  pause(false);
}
function canRefit() {
  if (room.online) return !paused && atDock(state.ship) && state.player.crew === state.ship.id;
  const p = state.player;
  // At a dock the berth holds the ship, so building is always allowed; the
  // sim is paused during the yard and the mooring hold resumes on leaving it.
  if (!paused && atDock(state.ship)) return true;
  return !paused && p.grounded && !p.rope && !p.onIsland;
}
function pause(value) {
  paused = value;
  $("parts").disabled = !canRefit();
  if (paused && document.pointerLockElement) document.exitPointerLock();
  jump = false;
  keys.clear();
  releaseButtons();
  $("alert").hidden = !paused;
  $("pause").setAttribute("aria-label", paused ? "Resume" : "Pause");
  $("pause").title = paused ? "Resume (Esc)" : "Pause (Esc)";
  $("pause").firstElementChild.firstElementChild.setAttribute(
    "d",
    paused ? "M8 6L17 12L8 18Z" : "M8 5v14 M16 5v14",
  );
}
const markers = [$("marker"), $("port")];
// The grapple target the grapple button fires at: a ring index,
// { local, part, type } on the ship, { fixed } on an island, or null when
// nothing valid is aimed at.
let selected = 0;
// Reading localStorage can itself throw (blocked storage), so ask defensively.
function settings() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}
// Toggle unless a saved choice says Hold. There is no settings screen yet (the
// UI is due a rework), so nothing in the game writes this key.
const grappleMode = loadGrappleMode(settings());
let reelIn = false;
// Right click, F and the touch Grapple button. A ring marker tap passes its
// ring index; otherwise the target is this frame's aimed choice.
function onlineGrapple(action, target) {
  if (action === "release") return room.online.action("drop");
  if (action !== "attach" && action !== "switch") return;
  const ship = Number.isInteger(target) ? state.ship : targetShip;
  const point = anchor(ship, target);
  if (!point) return;
  const origin = state.player.pos.clone();
  origin.y += chest;
  room.online.action("hook", {
    target: ship.id,
    revision: ship.revision,
    ring: Number.isInteger(target) ? target : null,
    terrain: !!target.fixed,
    direction: point.sub(origin).normalize().toArray(),
  });
}
function grapple(phase, index) {
  if (paused && phase === "down") return;
  const rope = state.player.rope;
  const target = index ?? selected;
  const action = grappleAction({
    button: "grapple",
    phase,
    tethered: !!rope,
    current: rope ? rope.index : null,
    target: room.online || isTargetValid(state, target) ? target : null,
    mode: grappleMode,
  });
  if (room.online) return onlineGrapple(action, target);
  if (action === "attach" || action === "switch") attach(state, target);
  if (action === "release") state.player.rope = null;
}
// Left click: reel in while held on a rope.
function primary(phase) {
  if (paused && phase === "down") return;
  const action = grappleAction({ button: "primary", phase, tethered: !!state.player.rope });
  reelIn = action === "reel-in";
  if (action === "primary") onPrimaryAction();
}
// Left click off the rope. Reserved for mining, which is not built yet.
function onPrimaryAction() {}
let mouseHeld = 0;
// A Hold-mode rope and a held reel end when the window loses the buttons.
function releaseButtons() {
  mouseHeld = 0;
  grapple("up");
  primary("up");
}
function openYard() {
  if (!canRefit()) return;
  if (document.pointerLockElement) document.exitPointerLock();
  keys.clear();
  jump = false;
  drag = null;
  if (room.online) return room.online.action("edit");
  yard.show(state);
}
$("parts").onclick = openYard;
// Take the helm straight from the builder: apply the design (refit owns the
// install and dialog close) then reuse the sim's helm-enter path, as pressing E
// on deck does. The builder enables the button only when the design has a helm.
$("takeHelm").onclick = () => {
  if ($("takeHelm").disabled || $("apply").disabled) return;
  if (room.online) {
    takeAfterBuild = true;
    $("apply").click();
    return;
  }
  $("apply").click();
  if (!state.piloting) {
    toggleHelm(state);
    if (state.piloting) {
      yaw = state.ship.yaw + forward;
      pitch = -0.07;
    }
  }
};
$("closeYard").onclick = () => yard.dialog.close();
$("resume").onclick = () => pause(false);

// Power and fuel charge gauges, overlaid on the HUD. Native <meter> elements are
// accessible and render a bar without extra CSS. Each row hides when its store is
// absent (no power store or fuel tank fitted); values are read defensively in render().
function makeGauge(label) {
  const row = document.createElement("div");
  row.style.cssText = "display:flex;align-items:center;gap:6px";
  const name = document.createElement("span");
  name.textContent = label;
  const meter = document.createElement("meter");
  meter.min = 0;
  meter.max = 1;
  meter.low = 0.15;
  meter.setAttribute("aria-label", `${label} charge`);
  const value = document.createElement("output");
  row.append(name, meter, value);
  return { row, meter, value };
}
const gaugeBox = document.createElement("div");
gaugeBox.id = "gauges";
gaugeBox.style.cssText =
  "position:fixed;left:14px;top:112px;display:flex;flex-direction:column;gap:4px;font:12px system-ui;color:#fff;text-shadow:0 1px 2px #000;z-index:4;pointer-events:none";
const powerGauge = makeGauge("Power");
const fuelGauge = makeGauge("Fuel");
gaugeBox.append(powerGauge.row, fuelGauge.row);
document.body.append(gaugeBox);
function setGauge(g, value, max) {
  g.row.hidden = !(Number(max) > 0);
  const frac = gaugeFill(value, max);
  g.meter.value = frac;
  g.value.textContent = `${Math.round(frac * 100)}%`;
}
// Discoverable hint for the altitude-hold keys, in the flight controls footer.
const altHint = document.createElement("span");
const altKbd = document.createElement("kbd");
altKbd.textContent = "- / = / 0";
altHint.append(altKbd, " Altitude hold");
$("flight").append(altHint);
// Trial-run readout (elapsed trial time, docking speed). Read defensively each
// frame; createState sets both fields, so it reads 0 until the first trip.
const trialEl = document.createElement("div");
trialEl.id = "trial";
trialEl.setAttribute("role", "status");
trialEl.style.cssText =
  "position:fixed;right:14px;top:112px;font:12px system-ui;color:#fff;text-shadow:0 1px 2px #000;z-index:4;pointer-events:none";
document.body.append(trialEl);

const clock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
function showTime() {
  $("clock").textContent = clock.format(new Date());
}
showTime();
setInterval(showTime, 10000);
$("reset").onclick = reset;
$("pause").onclick = () => pause(!paused);
// With a mouse a ring marker is part of the scene: a press, move or release on
// it does what it would do on the canvas behind it, so the mouse grapples only
// the aimed target. Only a touch or pen tap on a marker grapples that ring (a
// key press on a focused marker does not). On a device with both, each press is
// judged by the pointer that made it.
markers.forEach((m, i) => {
  let lastPointerType;
  m.onpointerdown = (e) => {
    lastPointerType = e.pointerType;
    if (e.pointerType === "mouse") canvas.onpointerdown(e);
  };
  m.onpointermove = (e) => {
    if (e.pointerType === "mouse") canvas.onpointermove(e);
  };
  m.onpointerup = (e) => {
    if (e.pointerType === "mouse") canvas.onpointerup(e);
  };
  m.oncontextmenu = (e) => e.preventDefault();
  m.onclick = (e) => {
    if (markerTap({ pointerType: e.pointerType, detail: e.detail, lastPointerType }))
      grapple("down", i);
  };
});
function onlinePress(code) {
  const { action } = room.online;
  switch (code) {
    case "KeyE":
      if (state.player.rope) return false;
      action(state.piloting ? "release" : "take");
      break;
    case "KeyC":
      action("climb");
      break;
    case "KeyG":
      action(state.ship.moored ? "cast" : "moor");
      break;
    case "KeyH":
      action("repair", { part: selected?.part });
      break;
    case "KeyT":
      action("reef");
      break;
    case "BracketLeft":
    case "BracketRight":
      action("trim", { up: code === "BracketRight" });
      break;
    case "Minus":
    case "Equal":
    case "Digit0":
      action("height", {
        value:
          code === "Digit0"
            ? null
            : (state.ship.altitudeTarget ?? state.ship.altitude) + (code === "Equal" ? 5 : -5),
      });
      break;
    case "Space":
      if (!state.player.rope) return false;
      action("drop");
      break;
    default:
      return false;
  }
  return true;
}
function press(code) {
  if (code === "KeyB") return openYard();
  if (room.online && code === "KeyE" && state.player.rope) {
    keys.add(code);
    return;
  }
  if (room.online && !paused && onlinePress(code)) return;
  if (code === "KeyV" && !paused) thirdPerson = !thirdPerson;
  soloOrSharedPress(code);
}
function soloOrSharedPress(code) {
  if (code === "Escape") pause(!paused);
  if (code === "KeyR") reset();
  if (paused) return;
  // Sail trim ([ / ]) nudges the sheet; reef (T) cycles full -> half -> storm.
  if (code === "BracketLeft") trimSail(state, -0.1);
  if (code === "BracketRight") trimSail(state, 0.1);
  if (code === "KeyT") reefSail(state);
  // Altitude hold (- / =): lower or raise the hold altitude by 5 m, starting from
  // the current altitude when the hold is off. The sim's setter keeps it in the
  // flight band. 0 switches the hold off. Holding Space or Q flies by hand; the
  // hold re-captures where the ship is on release.
  if (code === "Minus" || code === "Equal") {
    const current = state.ship.altitudeTarget ?? state.ship.altitude;
    setAltitudeTarget(state, current + (code === "Equal" ? 5 : -5));
  }
  if (code === "Digit0") setAltitudeTarget(state, null);
  // Moor (G) holds the ship at a nearby dock when slow enough; press again to cast off.
  if (code === "KeyG") {
    if (state.ship.moored) unmoor(state);
    else moor(state);
  }
  // Dock repair (H): restore the part under the reticle to full health at a dock.
  // Free for now (supplies/crafting parked), like the yard's Repair all for one part.
  if (code === "KeyH" && atDock(state.ship) && typeof selected === "object" && selected?.part) {
    repairPart(state.ship.parts, selected.part);
  }
  if (code === "KeyC") {
    // Climb a ladder if one is in reach; otherwise try to pull up over a deck ledge.
    climbLadder(state);
    if (!state.player.climb) grabLedge(state);
    return;
  }

  if (code === "Space" && !state.piloting) {
    if (state.player.rope) {
      jump = false;
      state.player.rope = null;
      return;
    }
    jump = true;
  }
  if (code === "KeyE") {
    toggleHelm(state);
    if (state.piloting) {
      yaw = state.ship.yaw + forward;
      pitch = -0.07;
    }
  }
  if (code === "KeyF") grapple("down");
  keys.add(code);
}
function release(code) {
  keys.delete(code);
  if (code === "KeyF") grapple("up");
}
$("climbLadder").onclick = () => press("KeyC");
$("mooring").onclick = () => {
  press("KeyG");
  keys.delete("KeyG");
};
const touch = setupTouch(press, release);
window.addEventListener("keydown", (e) => {
  if (yard.dialog.open || room.open) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === "Space") e.preventDefault();
  if (!e.repeat) press(e.code);
});
window.addEventListener("keyup", (e) => release(e.code));
window.addEventListener("blur", () => {
  keys.clear();
  releaseButtons();
});
// Drag also works when the browser doesn't allow pointer lock.
function look(dx, dy) {
  if (paused) return;
  yaw -= dx * 0.004;
  pitch = T.MathUtils.clamp(pitch - dy * 0.004, -1.52, 1.52);
}
// A second mouse button pressed or released while another is held arrives as
// pointermove, not pointerdown or pointerup, so compare the held buttons.
// Right (2) grapples with or without pointer lock; left (1) is the primary
// button only under pointer lock, since unlocked it looks and takes the lock.
function mouseButtons(e) {
  if (e.pointerType !== "mouse") return;
  const changed = e.buttons ^ mouseHeld;
  mouseHeld = e.buttons;
  if (changed & 2) grapple(e.buttons & 2 ? "down" : "up");
  if (changed & 1) primary(e.buttons & 1 && document.pointerLockElement === canvas ? "down" : "up");
}
canvas.oncontextmenu = (e) => e.preventDefault();
canvas.onpointerdown = (e) => {
  if (paused) return;
  mouseButtons(e);
  if (document.pointerLockElement === canvas || e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, y: e.clientY, moved: false };
};
canvas.onpointermove = (e) => {
  mouseButtons(e);
  if (document.pointerLockElement === canvas) look(e.movementX, e.movementY);
  else if (drag) {
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    drag = { x: e.clientX, y: e.clientY, moved: drag.moved || !!dx || !!dy };
    look(dx, dy);
  }
};
canvas.onpointerup = (e) => {
  mouseButtons(e);
  if (drag && !drag.moved && e.pointerType === "mouse" && e.button === 0)
    canvas.requestPointerLock?.()?.catch(() => {});
};
canvas.onlostpointercapture = () => {
  drag = null;
};
function advance(input) {
  if (room.online) room.online.input(input, yaw);
  else step(state, input);
}
function update() {
  const x = T.MathUtils.clamp(keys.has("KeyD") - keys.has("KeyA") + touch.axes.x, -1, 1);
  const z = T.MathUtils.clamp(keys.has("KeyS") - keys.has("KeyW") + touch.axes.z, -1, 1);
  if (state.piloting) {
    const previous = state.ship.yaw;
    advance({ thrust: -z, steer: x, lift: keys.has("Space") - keys.has("KeyQ") });
    yaw += state.ship.yaw - previous;
    return;
  }
  if (state.player.grounded && !state.player.onIsland) yaw += state.ship.turn * DT;
  advance({
    x: x * Math.cos(yaw) + z * Math.sin(yaw),
    z: z * Math.cos(yaw) - x * Math.sin(yaw),
    jump,
    reel: T.MathUtils.clamp(keys.has("KeyE") - keys.has("KeyQ") - reelIn, -1, 1),
    sprint: keys.has("ShiftLeft") || keys.has("ShiftRight"),
  });
  jump = false;
}

function aimedSurface(hit, p, ship) {
  targetShip = ship;
  if (!hit) return null;
  const distance = hit.point.distanceTo(p.pos.clone().addScaledVector(up, 0.85));
  let root = hit.object;
  while (root.parent && root.parent !== scene) root = root.parent;
  if (root === land) return { target: { fixed: hit.point }, distance };
  targetShip = root.userData.ship ?? ship;
  const part = hit.object.userData.part;
  const local = root.worldToLocal(hit.point.clone());
  if (part) local.sub(targetShip.parts[part]);
  return { target: { local, part, type: targetShip.parts[part]?.type }, distance };
}
function render() {
  const others = drawOthers(room.online?.world, state, yard.dialog.open);
  const { ship, player: p } = state;
  boat.position.copy(ship.pos);
  boat.rotation.set(ship.bank, ship.yaw, 0, "YXZ");
  debrisView.sync(ship.debris);
  mooringView.update(state);
  gull.rotation.y = 0.69 + 0.32 * Math.sin(state.time * 1.9);
  gull.rotation.z = 0.08 * Math.sin(state.time * 3.7);
  lamp.rotation.x = 0.09 * Math.sin(2.2 * state.time) + 0.19 * ship.turn;
  wheel.rotation.x = -ship.turn * 0.8;
  sun.position.copy(p.pos).add(lightOffset);
  sun.target.position.copy(p.pos);
  // Distant scenery stays at the horizon. Only nearby objects use full world scale.
  scenery.position.copy(ship.pos);
  scenery.position.x -= 10 * Math.sin(ship.pos.x / 38);
  scenery.position.z -= 10 * Math.sin(ship.pos.z / 38);
  scenery.position.y *= 0.5;
  if (yard.dialog.open) {
    const preview = yard.preview(boat, updateParts);
    gloves.visible = false;
    pilot(state, yaw, false);
    grappleView.hide();
    wind(state, true, yard.parts);
    updateSky(preview.position, state.time);
    renderer.render(scene, preview);
    return;
  }
  updateParts(ship.parts, ship.spin);
  const hull = ship.parts.hull;
  const percent = `${healthOf(hull)}%`;
  if ($("percent").value !== percent) {
    $("percent").value = percent;
    $("health").style.setProperty("--hp", percent);
    $("health").classList.toggle("low", healthOf(hull) < 40);
  }
  $("hullLabel").textContent = hull.type === "keel" ? "Keel" : "Hull";
  $("parts").disabled = !canRefit();
  $("parts").classList.toggle(
    "damaged",
    Object.values(ship.parts).some((part) => healthOf(part) < 100),
  );

  const ladder = nearbyLadder(state);
  const ledge = ladder ? null : nearbyLedge(state);
  $("climbLadder").hidden = !ladder && !ledge;
  const climbKey = touchScreen.matches ? "" : "C · ";
  const guide = ladder
    ? ladder.down
      ? `${climbKey}Climb down`
      : `${climbKey}Climb up`
    : ledge
      ? `${climbKey}Climb up`
      : ship.impact
        ? impactLabel(ship.impact, ship.parts)
        : p.onIsland
          ? inscriptionAt(p.pos)
          : null;
  const shown = guide ?? founderLabel(ship, state.time);
  $("guide").hidden = !shown;
  if (shown) $("guide").textContent = shown;
  const mooring = mooringCheck(state);
  const mooringLine = shown ? null : mooringPrompt(state, mooring, touchScreen.matches);
  if (mooringLine) {
    $("guide").hidden = false;
    $("guide").textContent = mooringLine;
  }
  const mooringLabel = mooringButton(state, mooring);
  $("mooring").hidden = !mooringLabel;
  if (mooringLabel) $("mooring").textContent = mooringLabel;
  wind(state, paused);
  camera.updateProjectionMatrix();
  camera.position.copy(p.pos);
  camera.position.y += 1.62 - (reducedMotion.matches ? 0 : dip);
  camera.rotation.set(pitch, yaw, reducedMotion.matches ? 0 : lean, "YXZ");
  boat.updateMatrixWorld();
  if (thirdPerson) {
    const offset = new T.Vector3(0.85, 0.05, 4.1).applyQuaternion(camera.quaternion);
    boom.set(camera.position, offset.clone().normalize());
    const obstacle = boom.intersectObjects([boat, land])[0];
    if (obstacle)
      offset.setLength(Math.min(offset.length(), Math.max(0, obstacle.distance - 0.16)));
    camera.position.add(offset);
  }
  const outside =
    thirdPerson && camera.position.distanceTo(p.pos.clone().addScaledVector(up, 1.62)) > 0.8;
  gloves.visible = !outside;
  const arm = pilot(state, yaw, outside);
  const glove = hands(state);
  camera.updateMatrixWorld();
  updateSky(camera.position, state.time);
  grappleView.update(
    p.rope,
    ropeAnchor(ship, p.rope),
    grappleView.launcher(outside, arm, glove),
    state.time,
  );
  // Movement input in world space, matching update()'s stick-to-world mapping.
  const ix = T.MathUtils.clamp(keys.has("KeyD") - keys.has("KeyA") + touch.axes.x, -1, 1);
  const iz = T.MathUtils.clamp(keys.has("KeyS") - keys.has("KeyW") + touch.axes.z, -1, 1);
  const input = {
    x: ix * Math.cos(yaw) + iz * Math.sin(yaw),
    z: iz * Math.cos(yaw) - ix * Math.sin(yaw),
  };
  const candidates = grappleCandidates(state, camera, input);
  candidates.forEach((c, i) => {
    const marker = markers[i];
    marker.hidden = !c.visible;
    if (!c.screen) return;
    marker.style.left = `${(c.screen.x + 1) * 50}%`;
    marker.style.top = `${(1 - c.screen.y) * 50}%`;
  });
  // The grapple fires at this frame's target: a ring only while aimed at it,
  // else the surface under the reticle (chooseTarget in src/targeting.js).
  // Nothing carries over from the last frame, so it never fires at a stale pick.
  aim.setFromCamera(center, camera);
  const hit = aim.intersectObjects([boat, land, ...others])[0];
  const surfaceHit = aimedSurface(hit, p, ship);
  selected = chooseTarget({ candidates, surfaceHit });
  const surface = selected !== null && typeof selected === "object" && !state.piloting;
  $("reticle").classList.toggle("ready", surface);
  // At a dock, aim at a damaged part to repair it (H); reuses the reticle's pick.
  const aimedPart = surface ? selected.part : null;
  if (atDock(ship) && aimedPart && ship.parts[aimedPart] && healthOf(ship.parts[aimedPart]) < 100) {
    $("guide").hidden = false;
    $("guide").textContent =
      `${touchScreen.matches ? "" : "H · "}Repair ${catalog[ship.parts[aimedPart].type]?.name ?? aimedPart}`;
  }
  markers.forEach((m, i) => {
    m.classList.toggle("active", i === selected);
  });
  $("flight").hidden = !state.piloting;
  $("foot").hidden = state.piloting;
  $("helm").hidden = !!p.rope || !p.grounded || p.onIsland;
  $("sprint").hidden = !!p.rope;
  $("jumpAction").textContent = p.rope ? "Let go" : "Jump / air jump";
  $("reel").hidden = !p.rope;
  $("length").textContent = p.rope ? ` · ${p.rope.length.toFixed(1)} m` : "";
  const next = grappleAction({
    button: "grapple",
    phase: "down",
    tethered: !!p.rope,
    current: p.rope ? p.rope.index : null,
    target: selected,
    mode: grappleMode,
  });
  const grappleLabel = { switch: "Switch", release: "Release" }[next] ?? "Grapple";
  $("action").textContent = grappleLabel;
  touch.show(state.piloting ? "flight" : p.rope ? "rope" : "deck", grappleLabel);
  // Unlocked, a left click takes mouse look instead of reeling.
  $("reelKey").textContent = document.pointerLockElement === canvas ? "Left click / Q" : "Q";
  $("status").textContent = p.climb
    ? "Climbing"
    : p.rope
      ? "Tethered"
      : p.onIsland
        ? "On island"
        : p.grounded
          ? "On deck"
          : "In air";
  if (state.piloting) {
    $("status").textContent = "At helm";
    const vx = ship.vel.x;
    const vz = ship.vel.z;
    const sp = Math.hypot(vx, vz);
    // sail-trials.js measures headings as atan2(z, x), so the heading is -yaw.
    // Below 1 mm/s the readout shows 0°, not the angle of a drift too slow to see.
    const drift = sp > 1e-3 ? leeway(-ship.yaw, ship.vel) : 0;
    const vmg = speedMadeGood(ship.vel, ship.pos, BUOY);
    const heading = headingToCompass(ship.yaw);
    const hold = formatHold(ship);
    $("length").textContent =
      ` · ${sp.toFixed(1)} m/s · heading ${String(heading.deg).padStart(3, "0")}° ${heading.label} · climb ${formatVerticalSpeed(ship.vel.y)} · hold ${hold} · trim ${ship.sailTrim.toFixed(1)} · reef ${Math.round(ship.reef * 100)}% · leeway ${((drift * 180) / Math.PI).toFixed(0)}° · VMG ${vmg.toFixed(1)} m/s`;
  }
  if (ship.moored) $("status").textContent = "Moored";
  // Charge gauges read the energy store defensively; the box hides with no store.
  const maxPower = ship.maxPower ?? 0;
  const maxFuel = ship.maxFuel ?? 0;
  setGauge(powerGauge, ship.power ?? 0, maxPower);
  setGauge(fuelGauge, ship.fuel ?? 0, maxFuel);
  gaugeBox.hidden = !(maxPower > 0) && !(maxFuel > 0);
  // Trial-timing readout, read defensively (formatTrial leaves out a non-finite field).
  const trial = formatTrial(ship.trialTime, ship.dockingSpeed);
  trialEl.textContent = trial;
  trialEl.hidden = !trial;
  renderer.render(scene, camera);
}
let last = performance.now(),
  accumulator = 0;
function networkFrame(now) {
  if (!room.online) return;
  const next = room.online.render(now);
  if (!next) return;
  if (next.piloting) {
    if (!state.piloting) {
      yaw = next.ship.yaw + forward;
      pitch = -0.07;
    } else yaw += next.ship.yaw - state.ship.yaw;
  }
  state = next;
}
function frame(now) {
  networkFrame(now);
  if (room.online || (!paused && !yard.dialog.open && !room.open))
    accumulator += Math.min((now - last) / 1000, 0.1);
  last = now;
  while (accumulator >= DT) {
    const p = state.player;
    const falling = p.grounded ? 0 : Math.max(0, -p.vel.y);
    if (paused || yard.dialog.open || room.open) room.online?.input({}, yaw);
    else update();
    const lateral = p.vel.x * Math.cos(yaw) - p.vel.z * Math.sin(yaw);
    const roll = state.piloting ? state.ship.bank * 0.32 : p.rope ? -0.006 * lateral : 0;
    lean += 0.09 * (T.MathUtils.clamp(roll, -0.09, 0.09) - lean);
    dip = p.grounded && falling > 3 ? Math.min(0.19, falling * 0.013) : dip * 0.84;
    const speed = state.piloting ? state.ship.vel.length() : p.grounded ? 0 : p.vel.length();
    const boost = reducedMotion.matches ? 0 : T.MathUtils.clamp((speed - 4) * 0.58, 0, 10);
    camera.fov += 0.12 * (baseFov + boost - camera.fov);
    accumulator -= DT;
  }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
