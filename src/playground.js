// Dev-only traversal/physics playground. Never part of normal play: it is reached
// only at playground.html?dev=playground and is not imported by the game entry.
// It drives the real sim (src/sim.js) and draws live diagnostic overlays so the
// movement and grapple feel can be probed without the player UI in the way.

import * as T from "../vendor/three.module.min.js";
import { grappleTargetScores, groundInfo } from "./diagnostics.js";
import { isTargetValid } from "./grapple-candidates.js";
import { anchor, attach, createState, DT, hooks, step } from "./sim.js";
import { islands } from "./terrain.js";
import { replay, sampleTrace } from "./trace.js";

const up = new T.Vector3(0, 1, 0);
// Anchor marker colours: the ring F fires at, a ring that could be picked, and
// a ring that is out of view, out of sight or out of reach.
const TARGET_COLOR = 0x2fd16b;
const ELIGIBLE_COLOR = 0xff5a3c;
const BLOCKED_COLOR = 0x8a8f99;

// Fan-triangulate the island faces (triangles and quads) into one mesh.
function meshFromFaces(islandList, pick, color, opacity = 1) {
  const positions = [];
  for (const land of islandList) {
    for (const polygon of pick(land).flat()) {
      for (let i = 2; i < polygon.length; i++) {
        for (const v of [polygon[0], polygon[i - 1], polygon[i]]) positions.push(v.x, v.y, v.z);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  const material = new T.MeshLambertMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    side: T.DoubleSide,
    flatShading: true,
  });
  return new T.Mesh(geometry, material);
}

export function start(canvas, overlay) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  const scene = new T.Scene();
  scene.background = new T.Color(0x8ad6ee);
  const camera = new T.PerspectiveCamera(74, 1, 0.035, 1000);
  scene.add(camera);
  scene.add(new T.HemisphereLight(0xd5edff, 0xffdbc5, 1.8));
  const sun = new T.DirectionalLight(0xffe7bb, 2.0);
  sun.position.set(12, 18, 8);
  scene.add(sun);

  // The world to traverse: island tops to walk and undersides to grapple past.
  scene.add(meshFromFaces(islands, (land) => land.wedges, 0x6fae5a));
  scene.add(meshFromFaces(islands, (land) => land.cliffs, 0x7a6a53));

  const state = createState();
  // Start on the practice island so the scene opens grounded and visible.
  state.player.pos.set(1, 0, 12);
  state.player.onIsland = true;

  const body = new T.Mesh(
    new T.CapsuleGeometry(0.3, 1.2, 4, 8),
    new T.MeshLambertMaterial({ color: 0xffcc48 }),
  );
  scene.add(body);

  // Grapple anchor markers, plus a surface contact dot and normal line.
  const anchorMarkers = hooks.map(() => {
    const m = new T.Mesh(
      new T.SphereGeometry(0.18, 10, 10),
      new T.MeshBasicMaterial({ color: 0xff5a3c }),
    );
    scene.add(m);
    return m;
  });
  const contactDot = new T.Mesh(
    new T.SphereGeometry(0.12, 8, 8),
    new T.MeshBasicMaterial({ color: 0x1b6cff }),
  );
  scene.add(contactDot);
  const normalLine = new T.Line(
    new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
    new T.LineBasicMaterial({ color: 0x1b6cff }),
  );
  scene.add(normalLine);
  const rope = new T.Line(
    new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
    new T.LineBasicMaterial({ color: 0xffc764 }),
  );
  scene.add(rope);

  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    renderer.setSize(innerWidth, innerHeight);
  }
  window.addEventListener("resize", resize);
  resize();

  // Input: the same mapping as the game, character only (no helm).
  const forward = -Math.PI / 2;
  let yaw = forward;
  let pitch = -0.2;
  const keys = new Set();
  let jump = false;
  let drag = null;
  // The ring F fires at, kept like game.js keeps its selection: the frame's pick
  // replaces it, and it is dropped once it goes out of reach or sight.
  let held = null;
  function toggleRope() {
    const p = state.player;
    if (p.rope) {
      p.rope = null;
      return;
    }
    if (isTargetValid(state, held)) attach(state, held);
  }
  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === "Space") e.preventDefault();
    if (e.repeat) return;
    if (e.code === "Space") {
      if (state.player.rope) state.player.rope = null;
      else jump = true;
    }
    if (e.code === "KeyF") toggleRope();
    if (e.code === "KeyR") reset();
    if (e.code === "KeyT") runReplayCheck();
    keys.add(e.code);
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => keys.clear());
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY };
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    yaw -= (e.clientX - drag.x) * 0.004;
    pitch = T.MathUtils.clamp(pitch - (e.clientY - drag.y) * 0.004, -1.5, 1.5);
    drag = { x: e.clientX, y: e.clientY };
  };
  canvas.onpointerup = () => {
    drag = null;
  };

  function reset() {
    const fresh = createState();
    state.player = fresh.player;
    state.ship = fresh.ship;
    state.time = 0;
    state.piloting = false;
    state.player.pos.set(1, 0, 12);
    state.player.onIsland = true;
  }

  let replayResult = "";
  function runReplayCheck() {
    const a = replay(sampleTrace(), 30).state.player;
    const b = replay(sampleTrace(), 60).state.player;
    const c = replay(sampleTrace(), 120).state.player;
    const d30 = a.pos.distanceTo(b.pos);
    const d120 = c.pos.distanceTo(b.pos);
    replayResult = `replay Δ30=${d30.toExponential(1)} Δ120=${d120.toExponential(1)}`;
  }

  // Movement input in world space, the same stick-to-world mapping as the game.
  function worldInput() {
    const x = T.MathUtils.clamp((keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0), -1, 1);
    const z = T.MathUtils.clamp((keys.has("KeyS") ? 1 : 0) - (keys.has("KeyW") ? 1 : 0), -1, 1);
    return { x: x * Math.cos(yaw) + z * Math.sin(yaw), z: z * Math.cos(yaw) - x * Math.sin(yaw) };
  }

  function update() {
    step(state, {
      ...worldInput(),
      jump,
      reel: (keys.has("KeyE") ? 1 : 0) - (keys.has("KeyQ") ? 1 : 0),
    });
    jump = false;
  }

  const num = (n) => n.toFixed(2);
  const vec = (v) => `${num(v.x)}, ${num(v.y)}, ${num(v.z)}`;
  const term = (n) => `${n < 0 ? "" : "+"}${num(n)}`;
  const yes = (b) => (b ? "yes" : "no ");
  // One candidate per line: total, weighted terms, the gates, and the pick.
  function scoreLine(e) {
    const mark = e.picked ? "  <- pick" : e.id === held ? "  <- held" : "";
    return (
      `  ${e.label}  ${num(e.score)} = align ${term(e.terms.align)} input ${term(e.terms.input)}` +
      ` dist ${term(e.terms.distance)} (${num(e.distance)} m) sticky ${term(e.sticky)}` +
      `  view ${yes(e.inView)} sight ${yes(e.inSight)} ok ${yes(e.eligible)}${mark}`
    );
  }
  function drawOverlay(renderDt, simSteps) {
    const p = state.player;
    const ground = groundInfo(p.pos.x, p.pos.z);
    if (held !== null && !isTargetValid(state, held)) held = null;
    const scores = grappleTargetScores(state, camera, { input: worldInput(), held });
    const pick = scores.find((e) => e.picked);
    if (pick) held = pick.id;
    contactDot.visible = !!ground;
    normalLine.visible = !!ground;
    if (ground) {
      contactDot.position.copy(ground.point);
      normalLine.geometry.setFromPoints([
        ground.point,
        ground.point.clone().addScaledVector(ground.normal, 1.5),
      ]);
    }
    anchorMarkers.forEach((m, i) => {
      const entry = scores.find((e) => e.id === i);
      m.visible = !!entry;
      if (!entry) return;
      m.position.copy(entry.anchor);
      const target = entry.id === held;
      m.material.color.setHex(
        target ? TARGET_COLOR : entry.eligible ? ELIGIBLE_COLOR : BLOCKED_COLOR,
      );
      m.scale.setScalar(target ? 1.6 : 1);
    });
    rope.visible = !!p.rope;
    if (p.rope) {
      rope.geometry.setFromPoints([
        p.pos.clone().addScaledVector(up, 0.85),
        anchor(state.ship, p.rope.index),
      ]);
    }
    const lines = [
      "TRAVERSAL PLAYGROUND (dev)",
      "WASD move · drag look · Space jump/release · F grapple · Q/E reel · R reset · T replay",
      "",
      `position   ${vec(p.pos)}`,
      `velocity   ${vec(p.vel)}  |v|=${num(p.vel.length())}`,
      `grounded   ${p.grounded}   onIsland ${p.onIsland}   airJump ${p.airJump}`,
      `surface n  ${ground ? vec(ground.normal) : "—"}`,
      `contact    ${ground ? vec(ground.point) : "—"}`,
      `rope       ${p.rope ? `len ${num(p.rope.length)} m  tension(pull) ${num(p.rope.pull)}` : "—"}`,
      `grapple    F -> ${held === null ? "nothing" : `ring ${held}`}`,
      ...scores.map(scoreLine),
      "",
      `sim time   ${num(state.time)} s   sim steps/frame ${simSteps}`,
      `frame      ${(renderDt * 1000).toFixed(1)} ms   ~${Math.round(1 / renderDt)} fps`,
      replayResult,
    ];
    overlay.textContent = lines.join("\n");
  }

  let last = performance.now();
  let accumulator = 0;
  function frame(now) {
    const renderDt = Math.min((now - last) / 1000, 0.1);
    last = now;
    accumulator += renderDt;
    let simSteps = 0;
    while (accumulator >= DT) {
      update();
      accumulator -= DT;
      simSteps++;
    }
    const p = state.player;
    const eye = p.pos.clone().addScaledVector(up, 1.0);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    const back = new T.Vector3(0, 0, 1).applyEuler(camera.rotation);
    camera.position.copy(eye).addScaledVector(back, 7);
    body.position.copy(p.pos).addScaledVector(up, 0.9);
    camera.updateMatrixWorld();
    drawOverlay(renderDt, simSteps);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
