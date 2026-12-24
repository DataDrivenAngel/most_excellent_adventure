import { angleOfAttack, apparentSpeed, apparentWind, sailDrag, sailLift } from "./aero.js";
import {
  along,
  catalog,
  custom,
  deckHeight,
  directions,
  footings,
  healthOf,
  incline,
  inSupport,
  moduleOf,
  pieces,
  supported,
} from "./hull.js";
import { LIFT, liftCapacity, loadWeight, remainingLift, withinLiftLimit } from "./lift.js";
import { damage, HARMLESS_SPEED, repairPart, starter, stats } from "./parts.js";
import { MAX_RANGE } from "./targeting.js";
// Meters, seconds, Y up. No renderer, wall clock or browser input in this module.

import { Vector3 } from "../vendor/three.core.min.js";
import {
  circlesGap,
  collide,
  dockContact,
  hullCircles,
  hullReach,
  liveColliders,
} from "./contact.js";
import { repairDebrisId, spawnDebris, stepDebris } from "./debris.js";
import { FOUNDER_DELAY, FOUNDER_SINK } from "./founder.js";
import { dockPost, overTop, shoreAnchors } from "./mooring-layout.js";
import { ceilingAt, dockLanding, docks, groundAt, nearestDock } from "./terrain.js";

export const DT = 1 / 60;
const bow = new Vector3(1, 0, 0);
const up = new Vector3(0, 1, 0);
export const hooks = [new Vector3(1.65, 4.55, 2.85), new Vector3(1, 3.4, -2.7)];
export const chest = 0.85;
// Steering acceleration (m/s^2) on a rope, across the line. Like free air it
// fades to nothing once the player moves 10 m/s the way they steer, relative to
// the anchor, so pumping builds a swing without building speed without bound.
export const TETHER_STEER = 6;
// Ground run speeds (m/s) relative to the deck or island underfoot. Sprint has
// no stamina cost.
export const RUN_SPEED = 4.5;
export const SPRINT_SPEED = 7;
const HEAD = 1.95;
// Effective sail area in m^2 for the aero force model.
const SAIL_AREA = 12;
// Fraction of the cross-track (sideways) sail force that reaches the hull as
// leeway; the keel resists the rest. shortcut: constant, not a function of hull
// shape or speed - refine when the hull models lateral resistance.
const SAIL_LEEWAY = 0.35;
// Mooring limits: the ship must be this slow (m/s) and this close in altitude
// (m) to a dock to moor. The speed limit is HARMLESS_SPEED, the speed up to
// which a contact (island or dock) costs no health, so the two rules are one
// number. shortcut: fixed thresholds, not tuned per hull size.
const MOOR_MAX_SPEED = HARMLESS_SPEED;
const MOOR_MAX_RISE = 4;
// Away from a dock, a ship may moor at an island's shore when the nearest rim
// point is within this horizontal gap (m) of its nearest collider sphere. It
// is about the starter's beam (its engine spheres reach 2.46 + 0.56 m to each
// side, 6.04 m in all), so a ship can lie a hull's width off the rim but cannot
// tie up across a wider channel. The rise and speed limits are the dock's.
const SHORE_REACH = 6;
// Margin (m) on the island skip in nearestShore, far above rounding error.
const SKIP_SLACK = 0.01;
// The dock lamp spots (each a dock's old post) are fixed by the terrain, so
// they are found once.
const posts = docks.map((_, i) => dockPost(i));
// Closing speed (m/s) above which a contact counts as an impact and shows on
// the HUD; parts.damage only removes health above HARMLESS_SPEED.
const IMPACT_SPEED = 1;
// Seconds an impact stays on ship.impact for the HUD.
const IMPACT_SHOW = 1.5;
// Ticks the hull must stay clear of a dock, outside its berth, before touching
// it again counts as a new impact. Hysteresis, so jitter at the sensor edge
// cannot repeat the damage.
const DOCK_REARM_TICKS = 30;
// How far above the feet (m) a deck ledge may be and still be grabbed.
const LEDGE_REACH = 1.7;
// Rudder authority rises with apparent airflow and saturates at RUDDER_FULL
// (m/s); RUDDER_FLOOR keeps a minimum bite so a near-stationary ship can still
// be nudged. RUDDER_FULL sits below the flight trials' airspeeds so their full-
// authority steering is unchanged. shortcut: a single speed scale, not a real
// stall curve.
const RUDDER_FULL = 2;
const RUDDER_FLOOR = 0.78;
// Leeway damping, as the fraction of sideways speed shed per second. Each fin
// adds FIN_DAMP until the total reaches the FIN_MAX cap: one fin sheds 0.4 /s,
// two shed 0.8 /s, and a third adds only 0.05 /s more. Every fin damps the same
// regardless of where it sits or how damaged it is.
const FIN_DAMP = 0.4;
const FIN_MAX = 0.85;
// Power drawn per second at full drive, and power restored per unit of fuel a
// generator burns. shortcut: flat rates, not modelled per engine or throttle.
const ENGINE_DRAW = 300;
const CHARGE_PER_FUEL = 1;

// The one mooring rule, read by moor() and by the screen. Reads state only and
// returns plain data. A ship inside a dock's berth (horizontally) is checked
// against that dock, kind "dock": dock is its index in docks, radius its berth
// radius, distance the horizontal distance to its centre, rise the ship height
// minus the dock height, anchor a fixed legacy point, the old post's top, which
// nothing draws or ties to. Otherwise, for a ship whose origin is over no
// island's top (see shoreAnchors), a shore in reach (see SHORE_REACH) is
// checked, kind "shore": dock null, radius SHORE_REACH, distance the hull's gap
// to the rim, rise the ship height minus the ground at the shore anchor, anchor
// that point. With neither, reason is "far" with the nearest dock's numbers and
// kind and anchor null. speed is the ship speed. reason is the first failed
// limit ("moored", "foundered", "invalid", "no-dock", "far", "height", "fast"),
// else "ok". Every limit is inclusive.
export function mooringCheck(state) {
  const { ship } = state;
  const check = berthCheck(ship);
  if (ship.moored) return { ...check, ok: false, reason: "moored" };
  // moor() refuses a foundered ship wherever it is, so the screen must too.
  return ship.foundered ? { ...check, ok: false, reason: "foundered" } : check;
}

// Dock repair and the Shipyard off deck need a dock berth. A berth saved
// before shores has no kind and is a dock berth.
export function atDock(ship) {
  return Boolean(ship?.moored) && (ship.moored.kind === "dock" || ship.moored.kind === undefined);
}

// mooringCheck without the moored test: moor() re-berths a ship that is
// already moored, so it decides on geometry and speed alone.
function berthCheck(ship) {
  const speed = ship.vel.length();
  const { x, y, z } = ship.pos;
  const unplaced = {
    ok: false,
    dock: null,
    radius: null,
    distance: null,
    rise: null,
    kind: null,
    anchor: null,
  };
  // NaN fails every `>` limit test below and would read as ok, so reject it here.
  if (![x, y, z, speed].every(Number.isFinite))
    return { ...unplaced, reason: "invalid", speed: null };
  const dock = nearestDock(x, z);
  const index = docks.indexOf(dock);
  const distance = dock && Math.hypot(x - dock.x, z - dock.z);
  if (dock && distance <= dock.r) {
    const post = posts[index];
    const anchor = post && { x: post.x, y: post.y + post.height, z: post.z };
    const fields = { dock: index, radius: dock.r, distance, rise: y - dock.y, speed };
    return limited({ ...fields, kind: "dock", anchor });
  }
  const { shore, gap } = nearestShore(ship);
  if (shore && gap <= SHORE_REACH) {
    const anchor = { x: shore.x, y: shore.y, z: shore.z };
    const fields = { dock: null, radius: SHORE_REACH, distance: gap, rise: shore.rise, speed };
    return limited({ ...fields, kind: "shore", anchor });
  }
  if (!dock) return { ...unplaced, reason: "no-dock", speed };
  const fields = { dock: index, radius: dock.r, distance, rise: y - dock.y, speed };
  return { ok: false, reason: "far", ...fields, kind: null, anchor: null };
}

// Of each island's shore anchor (nearest the ship's origin), the one whose rim
// point lies nearest the hull, with that gap; so a ship in a channel ties up to
// the shore its hull is beside. An island is skipped when its rim cannot come
// within SHORE_REACH of any sphere (by its corner farthest from the centre and
// hullReach, the farthest a sphere edge can lie from the ship's origin, plus a
// margin for rounding): that gap is out of reach, and an island in reach always
// beats it, so the berth is chosen exactly as without the skip. The colliders
// are built once, and only when some island is left.
function nearestShore(ship) {
  let best = { shore: null, gap: null };
  const { x, y, z } = ship.pos;
  if (overTop(x, z) || !ship.parts || typeof ship.parts !== "object") return best;
  const shores = shoreAnchors(x, z, y, SHORE_REACH + hullReach(ship.parts) + SKIP_SLACK);
  if (!shores.some(Boolean)) return best;
  const colliders = liveColliders(ship);
  if (colliders.length === 0) return best;
  const circles = hullCircles(ship, colliders);
  for (const shore of shores) {
    const gap = shore && circlesGap(circles, shore.edge.x, shore.edge.z);
    if (gap !== null && (best.gap === null || gap < best.gap)) best = { shore, gap };
  }
  return best;
}

// A check in reach of a dock or shore, with its height and speed limits applied.
function limited(fields) {
  let reason = "ok";
  if (Math.abs(fields.rise) > MOOR_MAX_RISE) reason = "height";
  else if (fields.speed > MOOR_MAX_SPEED) reason = "fast";
  return { ok: reason === "ok", reason, ...fields };
}

// True when the ship's origin is inside a dock's berth: within its radius
// horizontally and close enough in altitude.
function inBerth(ship, dock) {
  const reach = Math.hypot(ship.pos.x - dock.x, ship.pos.z - dock.z);
  return reach <= dock.r && Math.abs(ship.pos.y - dock.y) <= MOOR_MAX_RISE;
}

// Try to moor at the dock or shore the mooring check finds; then the ship holds
// the pose it has until unmoored. A refused attempt changes nothing: dock
// damage comes from contact (see dockStrike), never from pressing the key.
// Returns whether it moored.
export function moor(state) {
  const { ship } = state;
  if (ship.foundered) return false;
  const check = berthCheck(ship);
  if (!check.ok) return false;
  // Trial timing (roadmap sec 4): a dock records the speed this trial arrived
  // at; any moor stops the clock. Only docks start and finish a trial.
  if (check.kind === "dock") ship.dockingSpeed = ship.vel.length();
  ship.trialRunning = false;
  ship.moored = {
    x: ship.pos.x,
    y: ship.pos.y,
    z: ship.pos.z,
    kind: check.kind,
    anchor: check.anchor,
  };
  // Keys held from the approach must not undo the berth: the helm casts off
  // only on a new command, after a neutral tick (see step).
  ship.castOffArmed = false;
  ship.vel.setScalar(0);
  ship.turn = 0;
  // A berthed ship counts as touching its dock, so casting off and brushing
  // the dock on the way out is not a fresh strike. A shore opens no episode
  // and leaves lastDock, so a founder still recovers at the last dock.
  if (check.kind === "dock") {
    ship.dockContact = { dock: check.dock, clear: 0, struck: 0, berthed: true };
    ship.lastDock = check.dock;
  }
  return true;
}

export function strike(state, hit) {
  damage(state.ship.parts, hit);
  showImpact(state, hit, null);
}

// `dock` is the struck dock's index, null for an island.
function showImpact(state, hit, dock) {
  const { ship } = state;
  // Plain copies of the struck part's type and post-strike health, because the
  // part may break and detach below while `part` (its id) still names it.
  const part = ship.parts[hit.part];
  ship.impact = {
    part: hit.part,
    speed: hit.speed,
    type: part.type,
    health: healthOf(part),
    dock,
    until: state.time + IMPACT_SHOW,
  };
}

// Health a strike at `speed` takes from an undamaged copy of `part`, by
// parts.damage.
function lossAt(part, speed) {
  const probe = { part: { ...part, health: 100 } };
  damage(probe, { part: "part", speed });
  return 100 - probe.part.health;
}

// Dock contact, one strike per contact episode, sized by the episode's peak.
// The dock is a contact sensor, not a solid: nothing pushes the hull out,
// because a ship must be able to sit in its berth. Each tick the touching
// sphere driven hardest into the dock is the hit. The first hit faster than
// IMPACT_SPEED strikes that part; a later tick of the same episode that drives
// a part in harder raises the strike to that speed, and the part loses only
// the extra health the higher speed implies. So a graze that opens the episode
// cannot hide the ram that follows, and jitter cannot add damage beyond what
// the peak implies. `struck` is the closing speed struck so far (0 for none).
// A moored ship takes nothing, and an episode opened by mooring (berthed)
// never strikes. The episode (ship.dockContact) lasts while the hull touches
// the dock or sits in its berth, and ends after DOCK_REARM_TICKS ticks clear
// of both.
function dockStrike(state) {
  const { ship } = state;
  const hit = dockContact(ship);
  let episode = ship.dockContact;
  if (hit) {
    if (episode?.dock !== hit.dock) {
      episode = { dock: hit.dock, clear: 0, struck: 0, berthed: false };
      ship.dockContact = episode;
    }
    episode.clear = 0;
    if (ship.moored || episode.berthed) return;
    if (hit.speed <= IMPACT_SPEED || hit.speed <= episode.struck) return;
    const part = ship.parts[hit.part];
    const extra = lossAt(part, hit.speed) - lossAt(part, episode.struck);
    part.health = Math.max(0, healthOf(part) - extra);
    episode.struck = hit.speed;
    showImpact(state, hit, hit.dock);
    return;
  }
  if (!episode) return;
  const dock = docks[episode.dock];
  if (dock && inBerth(ship, dock)) episode.clear = 0;
  else if (++episode.clear >= DOCK_REARM_TICKS) ship.dockContact = null;
}

// Release a moored ship so it answers wind, lift and the pilot again. Leaving a
// dock starts (resets) the trial clock for the next run (roadmap sec 4);
// leaving a shore starts nothing. A berth without a kind (a state saved before
// shores existed) was a dock.
export function unmoor(state) {
  const { ship } = state;
  const shore = ship.moored?.kind === "shore";
  ship.moored = null;
  if (shore) return;
  ship.trialRunning = true;
  ship.trialTime = 0;
}

export function createState() {
  return {
    time: 0,
    ship: {
      pos: new Vector3(),
      vel: new Vector3(),
      yaw: 0,
      turn: 0,
      bank: 0,
      rollRate: 0,
      drive: 0,
      altitude: 0,
      impact: null,
      parts: starter(),
      spin: 0,
      wind: new Vector3(),
      sailTrim: 0, // heading offset applied to the sail, radians (0 = sheeted to the hull)
      reef: 1, // sail-area factor in [0, 1] (1 = full sail)
      moored: null, // { x, y, z, kind, anchor } while moored at a dock or shore, else null
      // { dock, clear, struck, berthed } while touching or berthed at docks[dock], see dockStrike
      dockContact: null,
      debris: [], // plain free bodies shed from broken sections, see debris.js
      debrisNextId: 0, // id the next debris body takes
      power: 0, // current charge; maxPower 0 means no store fitted (engines unlimited)
      maxPower: 0,
      fuel: 0, // current fuel; a generator burns it to recharge the store
      maxFuel: 0,
      altitudeTarget: null, // when set, the ship holds this altitude within lift
      altitudeManual: false, // true while a lift command overrides the hold
      trialTime: 0, // seconds since leaving a dock; advances only while a trial runs
      dockingSpeed: 0, // ship speed (m/s) recorded at the last successful mooring
      trialRunning: false, // true between leaving a dock and the next mooring
      lastDock: 0, // index in docks of the last dock moored at; a founder recovers there
      foundered: null, // { since, dock } while the root part is at 0 health, see founder
      recoveredAt: null, // state.time of the last recovery from a founder, for the HUD
      castOffArmed: false, // true once a moored ship has seen a neutral or unpiloted tick
    },
    piloting: false,
    player: {
      pos: new Vector3(-4.05, 0, 0.95),
      vel: new Vector3(),
      run: new Vector3(),
      grounded: true,
      onIsland: false,
      airJump: true,
      rope: null,
      climb: null, // ladder or ledge climb in progress, see climbLadder and grabLedge
    },
  };
}

export function deckLocal(ship, point) {
  return point.clone().sub(ship.pos).applyAxisAngle(up, -ship.yaw).applyAxisAngle(bow, -ship.bank);
}

export function deckWorld(ship, point) {
  return point.clone().applyAxisAngle(bow, ship.bank).applyAxisAngle(up, ship.yaw).add(ship.pos);
}

// The world point of a grapple target, or null for a ring when a custom hull
// has no sail module to hang it from. Pass targets through grappleTarget first.
export function anchor(ship, index = 0) {
  if (index.fixed) return new Vector3(index.fixed.x, index.fixed.y, index.fixed.z);
  if (index.local) {
    const part = ship.parts[index.part];
    const local = new Vector3(index.local.x, index.local.y, index.local.z);
    return deckWorld(ship, part?.x !== undefined ? local.add(part) : local);
  }
  if (custom(ship.parts)) {
    const mast = moduleOf(ship.parts, "sail");
    if (!mast) return null;
    return deckWorld(ship, new Vector3(0, 3.6, index === 0 ? 1.9 : -1.9).add(mast));
  }
  return deckWorld(ship, hooks[index]);
}

// A copy of a point as plain { x, y, z }, or null unless all three are finite.
function finitePoint(v) {
  if (!v || typeof v !== "object") return null;
  const { x, y, z } = v;
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) ? { x, y, z } : null;
}

// The sim's grapple boundary. Returns the target as fresh plain data, or null
// when it names nothing that exists on this ship right now. A target is a ring
// index, { fixed } (a world point) or { local, part } (a point in the part's
// frame; with no part, in the frame of the fixed starter hull, the only hull
// with part-less geometry). Deterministic and camera-free, so a server can
// resolve a client's request with it. Reach is checked by attach.
export function grappleTarget(ship, target) {
  if (Number.isInteger(target)) {
    const mounted = !custom(ship.parts) || moduleOf(ship.parts, "sail") !== undefined;
    // + 0 turns -0 into 0, which is what a JSON round trip stores.
    return target >= 0 && target < hooks.length && mounted ? target + 0 : null;
  }
  if (!target || typeof target !== "object") return null;
  if (Object.hasOwn(target, "fixed")) {
    const fixed = finitePoint(target.fixed);
    return fixed && { fixed };
  }
  const local = finitePoint(target.local);
  if (!local) return null;
  if (target.part === undefined) return custom(ship.parts) ? null : { local };
  if (typeof target.part !== "string" || !Object.hasOwn(ship.parts, target.part)) return null;
  return { local, part: target.part };
}

// The velocity of a rope's anchor point: a { fixed } point never moves; a ring
// or a { local } point moves with the ship.
function anchorVelocity(ship, index, point) {
  return index.fixed ? new Vector3() : velocityAt(ship, point);
}

export function velocityAt(ship, point) {
  const radius = point.clone().sub(ship.pos);
  const angular = bow
    .clone()
    .applyAxisAngle(up, ship.yaw)
    .multiplyScalar(ship.rollRate)
    .addScaledVector(up, ship.turn);
  return angular.cross(radius).add(ship.vel);
}

export function nearbyLadder(state) {
  const { player, ship } = state;
  if (!player.grounded || player.onIsland || state.piloting || player.rope || player.climb) return;
  const feet = deckLocal(ship, player.pos);
  for (const p of Object.values(ship.parts)) {
    if (p.type !== "ladder") continue;
    const high = along(p, 1);
    const down = feet.y > 1.99;
    const start = down ? high : p;
    if ((down || Math.abs(feet.y) < 0.01) && Math.hypot(start.x - feet.x, start.z - feet.z) < 0.74)
      return { p, high, down };
  }
}

export function climbLadder(state) {
  const ladder = nearbyLadder(state);
  if (!ladder) return;
  const { player, ship } = state;
  player.climb = { ...ladder, from: deckLocal(ship, player.pos), progress: 0 };
  player.grounded = false;
  player.run.setScalar(0);
}

// A walkable deck ledge an airborne character can grab and pull up onto, or
// undefined. Mirrors nearbyLadder but for an edge: the character must be off
// the deck, with a supported surface just above the feet and within reach to
// one side that they are not already standing over.
// shortcut: probes the four cardinal directions at a few reaches, not a full
// edge trace; enough for the hull grid.
export function nearbyLedge(state) {
  const { player, ship } = state;
  if (player.grounded || player.onIsland || state.piloting || player.rope || player.climb) return;
  const parts = ship.parts;
  const feet = deckLocal(ship, player.pos);
  for (const h of [2, 0]) {
    const rise = h - feet.y;
    if (rise < -0.05 || rise > LEDGE_REACH) continue; // surface must be above, within reach
    if (supported(parts, feet.x, feet.z, h)) continue; // already over the deck here
    for (const [dx, dz] of directions) {
      for (const d of [0.6, 1.0, 1.4]) {
        if (supported(parts, feet.x + dx * d, feet.z + dz * d, h))
          return { landing: new Vector3(feet.x + dx * d, h, feet.z + dz * d), from: feet };
      }
    }
  }
}

// Start a ledge climb when one is in reach. Opt-in, like climbLadder.
export function grabLedge(state) {
  const ledge = nearbyLedge(state);
  if (!ledge) return;
  state.player.climb = { ledge: true, ...ledge, progress: 0 };
  state.player.grounded = false;
  state.player.run.setScalar(0);
}

// Pull up over a deck ledge: rise to the surface height first (the grab), then
// slide inboard onto the landing cell. Mirrors the ladder climb's feel.
function ledgeStep(ship, player) {
  const { landing, from } = player.climb;
  const t = Math.min(1, player.climb.progress + DT / 0.7); // ~0.7 s pull-up
  player.climb.progress = t;
  const riseT = Math.min(1, t * 1.6); // vertical leads
  const slideT = Math.max(0, (t - 0.35) / 0.65); // inboard slide lags
  const point = new Vector3(
    from.x + (landing.x - from.x) * slideT,
    from.y + (landing.y - from.y) * riseT,
    from.z + (landing.z - from.z) * slideT,
  );
  player.pos.copy(deckWorld(ship, point));
  player.vel.copy(velocityAt(ship, player.pos));
  if (t === 1) {
    player.climb = null;
    player.grounded = true;
    player.airJump = true;
  }
}

function climbStep(ship, player) {
  if (player.climb.ledge) return ledgeStep(ship, player);
  const { p, high, from, down } = player.climb;
  const t = Math.min(1, player.climb.progress + DT / 1.05);
  player.climb.progress = t;
  const rise = down ? Math.max(0, 1.25 * (1 - t)) : t * 1.25;
  const point = new Vector3(p.x, 2 * Math.min(1, rise), p.z);
  const landing = new Vector3(high.x, 2, high.z);
  if (down) point.lerp(from, Math.max(0, 1 - t * 5));
  else if (t < 0.2) point.lerp(from, 1 - t * 5);
  else point.lerp(landing, Math.max(0, 5 * t - 4));
  player.pos.copy(deckWorld(ship, point));
  player.vel.copy(velocityAt(ship, player.pos));
  if (t === 1) {
    player.climb = null;
    player.grounded = true;
    player.airJump = true;
  }
}

export function toggleHelm(state) {
  if (state.ship.foundered) return;
  const was = state.piloting;
  if (state.player.grounded && !state.player.onIsland && !state.player.rope)
    state.piloting = !state.piloting;
  // Taking the helm is a new command, so a key already down may cast off.
  if (!was && state.piloting) state.ship.castOffArmed = true;
}

export function attach(state, index = 0) {
  if (state.player.climb || state.piloting) return;
  const { ship, player } = state;
  const target = grappleTarget(ship, index);
  if (target === null) return;
  const offset = player.pos.clone().sub(anchor(ship, target));
  offset.y += chest;
  const length = offset.length();
  if (!(length <= MAX_RANGE)) return;
  player.rope = { index: target, length, pull: player.grounded ? 0.78 : player.rope ? 0.48 : 0 };
  // Each grapple, including a switch to a new anchor, earns one air jump.
  player.airJump = true;
  if (player.grounded) {
    if (player.onIsland) player.vel.setScalar(0);
    else player.vel.copy(velocityAt(ship, player.pos));
    player.onIsland = false;
    player.vel.add(player.run).addScaledVector(offset.normalize(), -5);
    player.vel.y = Math.max(player.vel.y, 3);
    player.grounded = false;
  }
}

// A slack line does nothing. A taut line cancels only outward velocity
// relative to its moving endpoint, leaving the tangential swing intact.
export function constrain(player, point, velocity) {
  const axis = player.pos.clone().sub(point);
  axis.y += chest;
  const length = axis.length();
  if (length < player.rope.length || !length) return;
  axis.divideScalar(length);
  player.pos.addScaledVector(axis, player.rope.length - length);
  const outward = player.vel.clone().sub(velocity).dot(axis);
  player.vel.addScaledVector(axis, -Math.max(0, outward));
}

// True when the ship carries a mast or sail to drive. The fixed starter rig is
// the "mast" part; a custom hull raises a "sail" module.
function hasMast(parts) {
  return parts.mast?.type === "mast" || moduleOf(parts, "sail") !== undefined;
}

// Detach any placed piece that has broken: it leaves the hull as a free body
// that inherits the hull's velocity at its own location, drops out of stats and
// collision (it is deleted from ship.parts), and becomes a debris body (see
// debris.js). Any health that is not a positive number counts as broken (see
// hull.js healthOf), so a corrupt (NaN) health cannot pin a part on. Only grid-placed parts (those
// with an x) can detach, in sorted part-ID order so debris ids are stable. The
// root part, id "hull", never detaches on any hull and at any health: it is the
// hull's identity, and custom() reads it every tick. The starter's mast and
// engine mounts have no grid position, so they never detach either.
// shortcut: the debris is a point body, not a re-simulated rigid section, and
// nothing rebuilds hull connectivity for the pieces it leaves behind.
function detachBroken(state) {
  const { ship, player } = state;
  const broken = [];
  for (const [id, p] of Object.entries(ship.parts))
    if (id !== "hull" && p.x !== undefined && !(healthOf(p) > 0)) broken.push(id);
  for (const id of broken.sort()) {
    const p = ship.parts[id];
    const world = deckWorld(ship, new Vector3(p.x, p.y ?? 0, p.z));
    spawnDebris(ship, p.type, world, velocityAt(ship, world));
    delete ship.parts[id];
    // Release a rope anchored to the part that just broke, so the player is not
    // tethered to a vanished point. Their current (finite) velocity is kept, so
    // they simply fly free from where they were. shortcut: no snap impulse.
    if (player.rope?.index?.part === id) player.rope = null;
    // A ladder climb holds the ladder record itself; end it the same way, so the
    // player does not keep climbing a ladder that has left the ship.
    if (player.climb?.p === p) player.climb = null;
  }
}

// Summed energy capacity of the fitted parts: power-store capacity, fuel-tank
// capacity, and generator recharge rate. maxPower 0 means no store is fitted.
function energyCapacity(parts) {
  let maxPower = 0;
  let maxFuel = 0;
  let recharge = 0;
  for (const p of Object.values(parts)) {
    const c = catalog[p.type];
    if (!c) continue;
    maxPower += c.store ?? 0;
    maxFuel += c.tank ?? 0;
    recharge += c.recharge ?? 0;
  }
  return { maxPower, maxFuel, recharge };
}

// Number of fins fitted. None means fly skips leeway damping entirely, so a
// hull without a fin behaves exactly as before.
function finCount(parts) {
  let n = 0;
  for (const p of Object.values(parts)) if (p.type === "fin") n++;
  return n;
}

// Installed lift pods as { type, health }, read from the ship's parts. An empty
// list means no pods fitted, and fly keeps the original hover behaviour. Guard
// the lookup with `Object.hasOwn` so a client-supplied part type that is an
// inherited key ("constructor", "toString", "__proto__") is not counted as a
// pod: `LIFT[p.type] !== undefined` would be true for those and wrongly flip the
// ship out of free hover into zero-capacity lift-pod control. Matches the
// `Object.hasOwn` guard in lift.js `liftCapacity`.
export function liftPods(parts) {
  const pods = [];
  for (const p of Object.values(parts)) {
    if (Object.hasOwn(LIFT, p.type)) pods.push({ type: p.type, health: p.health });
  }
  return pods;
}

// Trim 0 and full sail: the sail as a foundered ship's wind force sees it.
const NEUTRAL_SAIL = { trim: 0, reef: 1 };

// The trim keys: nudge the sheet by `delta`, stopping at -1 or 1 in the
// direction moved. A foundered ship answers no control, and a step that is not
// a finite number is ignored.
export function trimSail(state, delta) {
  const { ship } = state;
  if (ship.foundered || !Number.isFinite(delta)) return;
  ship.sailTrim =
    delta < 0 ? Math.max(-1, ship.sailTrim + delta) : Math.min(1, ship.sailTrim + delta);
}

// The reef key: full -> half -> storm -> full. A foundered ship answers no control.
export function reefSail(state) {
  const { ship } = state;
  if (ship.foundered) return;
  ship.reef = ship.reef > 0.6 ? 0.5 : ship.reef > 0.3 ? 0.2 : 1;
}

// The sail controls as the force model uses them. A missing control keeps its
// default (trim 0, full sail) and a finite one clamps to its range: reef to
// [0, 1], trim to [-pi/2, pi/2]. If either is not a finite number the sail fails
// closed for the tick, furled and sheeted to the hull, so a corrupt control can
// neither throw nor produce force.
function sailControls(ship) {
  const trim = ship.sailTrim ?? 0;
  const reef = ship.reef ?? 1;
  if (!Number.isFinite(trim) || !Number.isFinite(reef)) return { trim: 0, reef: 0 };
  return {
    trim: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, trim)),
    reef: Math.max(0, Math.min(1, reef)),
  };
}

// Lift commands at or below this magnitude leave an altitude hold engaged, so
// analog stick noise cannot cancel it.
const HOLD_DEADBAND = 0.05;
// A moored ship at the helm casts off when thrust or lift exceeds this. It
// mirrors HOLD_DEADBAND so the stick noise that cannot cancel a hold cannot
// cast off either, and the same threshold applies to thrust.
const CAST_OFF_DEADBAND = HOLD_DEADBAND;
// The flight band in metres: the ship's altitude demand and any hold target stay
// inside it.
export const ALTITUDE_FLOOR = -12;
export const ALTITUDE_CEILING = 12;

// Set the altitude hold, or switch it off. A finite number is stored clamped to
// the flight band; null, undefined or any other value switches the hold off.
// This is the one validated entry point for the hold, like moor/unmoor; fly()
// still normalizes the target each tick for state restored from elsewhere.
export function setAltitudeTarget(state, value) {
  const { ship } = state;
  ship.altitudeTarget = ship.foundered ? null : heldTarget(value);
  if (ship.altitudeTarget === null) ship.altitudeManual = false;
}

// The one hold-target rule: anything but a finite number switches the hold off,
// and a finite target is held in the flight band. + 0 turns -0 into 0, so the
// stored target survives a JSON round trip.
function heldTarget(value) {
  return Number.isFinite(value)
    ? Math.max(ALTITUDE_FLOOR, Math.min(ALTITUDE_CEILING, value)) + 0
    : null;
}

function fly(ship, time, input) {
  // Normalised on every tick, moored or not, so a restored state cannot hold or
  // show a target outside the band.
  ship.altitudeTarget = heldTarget(ship.altitudeTarget);
  if (ship.moored) {
    // Moored to a dock: hold the berth, cancelling wind and gravity drift.
    // shortcut: a hard hold (snaps velocity to zero and re-seats the berth);
    // a sprung mooring line that lets the hull swing is a follow-up.
    ship.vel.setScalar(0);
    ship.pos.set(ship.moored.x, ship.moored.y, ship.moored.z);
    ship.turn = 0;
    ship.altitudeManual = false; // nobody flies the altitude by hand at a berth
    return;
  }
  // A foundered ship answers no control: engines, steering and lift are dead.
  const { thrust = 0, steer = 0, lift = 0 } = ship.foundered ? {} : input;
  const handling = stats(ship.parts);
  ship.drive += (thrust - ship.drive) * DT * 2.8;
  ship.spin += (4 + ship.drive * 24) * DT;
  // Energy: with a power store fitted, engines draw charge to make thrust and go
  // dead when it empties; a generator burns fuel to recharge it. No store
  // (maxPower 0) -> engines are unlimited and powerFactor stays 1, exactly as
  // today. UI gauges read ship.power/maxPower/fuel/maxFuel.
  const energy = energyCapacity(ship.parts);
  ship.maxPower = energy.maxPower;
  ship.maxFuel = energy.maxFuel;
  let powerFactor = 1;
  if (energy.maxPower > 0) {
    ship.power = Math.max(0, Math.min(energy.maxPower, ship.power));
    ship.fuel = Math.max(0, Math.min(energy.maxFuel, ship.fuel));
    if (energy.recharge > 0 && ship.fuel > 0 && ship.power < energy.maxPower) {
      const add = Math.min(
        energy.recharge * DT,
        energy.maxPower - ship.power,
        ship.fuel * CHARGE_PER_FUEL,
      );
      ship.power += add;
      ship.fuel -= add / CHARGE_PER_FUEL;
    }
    if (ship.power > 0)
      ship.power = Math.max(0, ship.power - ENGINE_DRAW * Math.abs(ship.drive) * DT);
    else powerFactor = 0; // empty store -> dead engines
  }
  // Rudder authority scales with apparent airflow over the control surface: a
  // ship moving fast (or in a strong breeze) answers the helm fully, a near-
  // stationary one keeps RUDDER_FLOOR (78%) of it. At the flight trials' airspeeds airflow exceeds
  // RUDDER_FULL, so authority is 1 and their steering is unchanged.
  const airflow = apparentSpeed(apparentWind(ship.wind, { x: ship.vel.x, z: ship.vel.z }));
  const authority = Math.max(RUDDER_FLOOR, Math.min(1, airflow / RUDDER_FULL));
  ship.turn +=
    (-steer * handling.turn * authority + handling.bias * ship.drive - ship.turn) * 3 * DT;
  ship.yaw += ship.turn * DT;
  const forward = new Vector3(Math.cos(ship.yaw), 0, -Math.sin(ship.yaw));
  ship.vel.addScaledVector(forward, ship.drive * handling.acceleration * powerFactor * DT);
  const tilt = -ship.turn * (0.055 + Math.min(0.12, Math.abs(ship.vel.dot(forward)) * 0.018));
  // High loads reduce the righting moment. Keep enough restoring force for
  // even a fully covered upper deck to recover when the pilot lets go.
  const stability = 1 - Math.min(0.44, Math.max(0, handling.height) * 0.52);
  ship.rollRate += (16 * (tilt - stability * ship.bank) - 5.6 * stability * ship.rollRate) * DT;
  ship.bank += ship.rollRate * DT;
  ship.vel.x *= 1 - DT * handling.drag;
  ship.vel.z *= 1 - DT * handling.drag;
  // Sail force: a set wind and a raised mast drive the hull. Zero wind
  // contributes nothing (early skip), so engine-only trials stay byte-for-byte
  // unchanged. Drag drives a dead run (downwind), lift drives a reach; the
  // along-heading part is forward drive and the cross part is leeway.
  const wind = ship.wind;
  if ((wind.x || wind.z) && hasMast(ship.parts)) {
    const apparent = apparentWind(wind, { x: ship.vel.x, z: ship.vel.z });
    const speed = apparentSpeed(apparent);
    if (speed > 1e-9) {
      // Trim offsets the sail's chord from the hull heading; reef scales the
      // working area. Defaults (0, 1) leave the force exactly as before. A
      // foundered ship answers no control, so its sail sits at those defaults.
      const { trim, reef } = ship.foundered ? NEUTRAL_SAIL : sailControls(ship);
      const area = SAIL_AREA * reef;
      const aoa = angleOfAttack(apparent, -ship.yaw + trim);
      const liftN = sailLift(speed, aoa, area);
      const dragN = sailDrag(speed, aoa, area);
      const dirx = apparent.x / speed;
      const dirz = apparent.z / speed;
      // Drag acts downwind; lift 90 degrees from it. Combine into one force.
      const fx = dragN * dirx - liftN * dirz;
      const fz = dragN * dirz + liftN * dirx;
      // Split into drive (along the heading) and leeway (across it). Drive is
      // applied in full; only SAIL_LEEWAY of the cross force reaches the hull.
      const crossx = -forward.z; // starboard unit in the x-z plane
      const crossz = forward.x;
      const along = fx * forward.x + fz * forward.z;
      const cross = fx * crossx + fz * crossz;
      // A foundered ship's sail drives nothing; the wind still pushes it sideways.
      const drive = ship.foundered ? 0 : along;
      const ax = drive * forward.x + SAIL_LEEWAY * cross * crossx;
      const az = drive * forward.z + SAIL_LEEWAY * cross * crossz;
      ship.vel.x += (ax / handling.mass) * DT;
      ship.vel.z += (az / handling.mass) * DT;
    }
  }
  // A fin bites the air and bleeds off sideways drift (leeway). With no fin
  // fitted the velocity is untouched, so finless hulls fly exactly as before.
  const fins = finCount(ship.parts);
  if (fins > 0) {
    const crossx = -forward.z; // starboard unit in the x-z plane
    const crossz = forward.x;
    const side = ship.vel.x * crossx + ship.vel.z * crossz;
    const shed = Math.min(FIN_MAX, fins * FIN_DAMP) * DT;
    ship.vel.x -= side * shed * crossx;
    ship.vel.z -= side * shed * crossz;
  }
  // Altitude. A controller proposes this tick's change of altitude demand, then
  // the lift limit constrains it, whichever controller made the proposal.
  const rate = handling.climb * DT;
  let target = ship.altitudeTarget;
  // Control-wheel steering: a lift command outside the deadband always flies the
  // ship by hand, exactly as with the hold off. With the hold off every command
  // counts, so the deadband never changes plain manual flight. The manual term
  // keeps the old operand order, not lift * rate, so it rounds exactly as before.
  const manual = target === null || Math.abs(lift) > HOLD_DEADBAND;
  let demand = manual
    ? lift * handling.climb * DT
    : Math.max(-rate, Math.min(rate, target - ship.altitude));
  const pods = liftPods(ship.parts);
  // A foundered ship has lost all its lift: it goes down at FOUNDER_SINK and
  // no command or hold can arrest it.
  if (ship.foundered) demand = -FOUNDER_SINK * DT;
  // No lift pods fitted: the original free hover with no lift limit, unchanged.
  else if (pods.length > 0) {
    const capacity = liftCapacity(pods);
    const weight = loadWeight(handling.mass);
    if (!withinLiftLimit(capacity, weight)) {
      // Overloaded: the lift deficit forces a descent no controller can arrest.
      // It sinks at the shortfall's fraction of the weight times handling.climb,
      // and climb falls as mass grows, so a bigger shortfall need not sink
      // faster. A commanded descent may be faster still. remainingLift is
      // negative here.
      const deficit = -remainingLift(capacity, weight) / weight; // fraction in (0, 1]
      demand = Math.min(demand, -(deficit * handling.climb * DT));
    }
  }
  ship.altitude = Math.max(ALTITUDE_FLOOR, Math.min(ALTITUDE_CEILING, ship.altitude + demand));
  // While the pilot flies by hand the hold follows, so letting go re-captures it
  // at the altitude the ship reached instead of running back to the old target.
  if (target !== null && manual) target = ship.altitude;
  ship.altitudeTarget = target;
  ship.altitudeManual = target !== null && manual;
  // A foundered ship has no hover left to bob on. The afloat sum keeps its
  // left-to-right order: regrouping it changes the last bits of every flight.
  const hover = ship.foundered
    ? ship.altitude
    : ship.altitude + 0.32 * Math.sin(time * 1.1) + 0.12 * Math.sin(time * 1.87);
  ship.vel.y += (4.4 * (hover - ship.pos.y) - 2.15 * ship.vel.y) * DT;
  ship.pos.addScaledVector(ship.vel, DT);
}

function station(ship, helm) {
  const tile = custom(ship.parts) && moduleOf(ship.parts, "helm");
  if (tile) return new Vector3(tile.x - 0.16, tile.y, tile.z);
  return helm ? new Vector3(-3.5, 0, 0.96) : new Vector3(-4.05, 0, 0.95);
}

// The standing point (ship-local) on the deck square nearest `local`, or null
// when the hull has none. Ties go to the lower part id, so the choice does not
// depend on the order parts were added.
function nearestFooting(parts, local) {
  let best = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const [, p] of pieces(parts).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!footings.includes(p.type)) continue;
    const point = new Vector3(p.x, p.y ?? 0, p.z);
    if (!supported(parts, point.x, point.z, point.y) || inSupport(parts, point)) continue;
    const distance = point.distanceToSquared(local);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = point;
    }
  }
  return best;
}

// Take the pilot off a helm that is gone and set them down (see setDown).
// Nobody flies the altitude by hand once the pilot is gone; a hold stays set
// and the ship keeps it unpiloted.
function recoverPilot(state) {
  state.piloting = false;
  state.ship.altitudeManual = false;
  setDown(state);
}

// Set the player down where something holds them up: on the nearest dock's
// island first, else on the nearest deck square still fitted. With neither,
// they keep their pose and velocity and fall under normal physics; grounded is
// never set without a surface under them.
function setDown(state) {
  const { player: p, ship } = state;
  p.run.setScalar(0);
  p.rope = null;
  p.climb = null;
  p.airJump = true;
  const dock = nearestDock(ship.pos.x, ship.pos.z);
  const landing = dock ? dockLanding(dock) : null;
  if (landing) {
    p.pos.set(landing.x, landing.y, landing.z);
    p.vel.setScalar(0);
    p.grounded = true;
    p.onIsland = true;
    return;
  }
  setOnDeck(state, deckLocal(ship, p.pos));
}

// Stand the player on the deck square nearest the ship-local point `local`,
// moving with the deck. With none fitted they are left to fall.
export function setOnDeck(state, local) {
  const { player: p, ship } = state;
  p.onIsland = false;
  const footing = nearestFooting(ship.parts, local);
  p.grounded = footing !== null;
  if (footing) {
    p.pos.copy(deckWorld(ship, footing));
    p.vel.copy(velocityAt(ship, p.pos));
  }
}

// Stand the player at the ship's helm station, as a deep fall respawns them.
export function respawn(state) {
  const { player: p, ship } = state;
  p.pos.copy(deckWorld(ship, station(ship, false)));
  p.vel.copy(ship.vel);
  p.run.setScalar(0);
  p.rope = null;
  p.grounded = true;
}

// Founder: the root part is at 0 health, so the ship is lost. It answers no
// control and falls (see fly) until recover brings it back. Its lift goes where
// it is, so it stops rising and goes down from the next tick. The pilot is put
// off the helm and stays where they stand; parts stay fitted.
function founder(state) {
  const { ship } = state;
  ship.foundered = { since: state.time, dock: dockIndex(ship.lastDock) };
  ship.moored = null;
  ship.drive = 0;
  ship.altitude = Math.max(ALTITUDE_FLOOR, Math.min(ALTITUDE_CEILING, ship.pos.y));
  ship.vel.y = Math.min(0, ship.vel.y);
  state.piloting = false;
  setAltitudeTarget(state, null);
}

// Recover a foundered ship at the dock it foundered after (ship.foundered.dock),
// moored in its berth with every part repaired and the stores full, as a yard
// Repair all and a refit would leave it. Parts that broke away stay lost. A
// player aboard (standing on the deck, or on a ladder or climb) stays aboard at
// the helm station (the nearest deck square on a hull without a helm) and loses
// any rope, as the deck moves to the dock without the rope's anchor. One ashore
// stays put; one in the air keeps falling under the deep-fall rule. A climb and
// a rope to the ship end; a rope fixed to the world (an island) held by a player
// who is not aboard names nothing the recovery moves, so it is kept.
function recover(state) {
  const { player: p, ship } = state;
  const aboard = !p.onIsland && (p.grounded || p.climb !== null);
  const local = deckLocal(ship, p.pos);
  const dock = docks[dockIndex(ship.foundered.dock)];
  ship.foundered = null;
  ship.recoveredAt = state.time;
  for (const id of Object.keys(ship.parts)) repairPart(ship.parts, id);
  refill(ship);
  ship.debris = [];
  ship.impact = null;
  setAltitudeTarget(state, null);
  ship.vel.setScalar(0);
  ship.turn = 0;
  ship.bank = 0;
  ship.rollRate = 0;
  ship.drive = 0;
  ship.pos.set(dock.x, dock.y, dock.z);
  ship.yaw = 0;
  ship.altitude = dock.y;
  moor(state);
  ship.trialTime = 0;
  recoverPassenger(state, aboard, local);
}

export function recoverPassenger(state, aboard, local) {
  const { player: p, ship } = state;
  // A { fixed } anchor is told apart as anchor and anchorVelocity do. Anything
  // else, a broken rope included, ends here.
  if (aboard || !p.rope?.index?.fixed) p.rope = null;
  p.climb = null;
  if (!aboard) return;
  p.airJump = true;
  if (custom(ship.parts) && !moduleOf(ship.parts, "helm")) {
    p.run.setScalar(0);
    setOnDeck(state, local);
  } else {
    p.onIsland = false;
    respawn(state);
  }
}

// The dock a stored index names: an integer own index of docks, else dock 0.
// lastDock and foundered.dock arrive in saves and snapshots, where "__proto__"
// or the string "1" would otherwise index the array.
function dockIndex(value) {
  return Number.isInteger(value) && Object.hasOwn(docks, value) ? value : 0;
}

// True once a foundered ship is due back: FOUNDER_DELAY seconds after it
// foundered, or as soon as it has fallen to the altitude floor. Half a tick of
// slack keeps the delay to an exact tick despite rounding in state.time. A
// record without a finite since, or with one later than state.time, has no
// time to wait from, so it is due at once.
function recoveryDue(state) {
  const { ship } = state;
  const since = ship.foundered.since;
  if (!Number.isFinite(since) || since > state.time) return true;
  return state.time - since >= FOUNDER_DELAY - DT / 2 || ship.pos.y <= ALTITUDE_FLOOR;
}

// Fill the power store and fuel tanks to the fitted capacity (0/0 with none).
function refill(ship) {
  const energy = energyCapacity(ship.parts);
  ship.maxPower = energy.maxPower;
  ship.maxFuel = energy.maxFuel;
  ship.power = energy.maxPower;
  ship.fuel = energy.maxFuel;
}

export function install(state, parts, replace) {
  const { player, ship } = state;
  ship.parts = parts;
  ship.impact = null;
  // A refit clears the bodies but keeps the id counter, so ids do not repeat in
  // practice; a corrupt counter is repaired by the same rule as at allocation,
  // which restarts it at 0 here because the bodies are already cleared.
  ship.debris = [];
  repairDebrisId(ship);
  ship.altitudeManual = false;
  player.rope = null;
  player.climb = null;
  // A refit leaves the ship fully charged and fuelled (0/0 when no energy parts).
  refill(ship);
  if (replace || state.piloting) {
    player.pos.copy(deckWorld(ship, station(ship, state.piloting)));
    player.run.setScalar(0);
    player.vel.copy(velocityAt(ship, player.pos));
    player.grounded = true;
    player.onIsland = false;
    player.airJump = true;
  }
}

// Resolve contacts in the moving ship frame after the rope has pulled the player.
// Leave the ladder opening and hatches clear. A walking passenger can step off
// the last tread, while an airborne passenger cannot pass through the floor.
function passengerContact(ship, player, from, to, walking) {
  const parts = ship.parts;
  const { x, y, z } = to;
  const slope = walking ? incline(parts, to, ship.bank) : null;
  if (inSupport(parts, to) || (walking && slope !== null && slope - from.y > 0.26)) {
    to.x = from.x;
    to.z = from.z;
    player.run.setScalar(0);
  }
  for (const h of [0, 2]) {
    const ceiling = h - 0.23 - 1.72;
    if (from.y >= h - 0.001 || to.y <= ceiling || !supported(parts, to.x, to.z, h)) continue;
    if (walking && h === 2 && from.y > 1.74) continue;
    if (from.y <= ceiling + 0.001) {
      to.y = ceiling;
      player.vel.y = Math.min(player.vel.y, velocityAt(ship, player.pos).y);
    } else if (!supported(parts, from.x, from.z, h)) {
      to.x = from.x;
      to.z = from.z;
    }
  }
  if (to.x !== x || to.y !== y || to.z !== z) player.pos.copy(deckWorld(ship, to));
}

// Clamp and sanitise an authoritative command before anything consumes it. A
// non-finite value (NaN or Infinity from a forged packet or a corrupt record)
// would propagate into ship or player position and never recover, and an
// over-range helm value is a speed hack. Each numeric field falls back to a
// safe default; helm and rope magnitudes are clamped to [-1, 1].
const finite = (v) => (Number.isFinite(v) ? v : 0);
const unit = (v) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
// Exported so the authoritative input boundary is directly testable and so a
// future netcode layer can reuse the exact same validation it already relies
// on at the `step` boundary.
export function sanitizeCommand(input) {
  // A command that is null or not an object (a dropped or malformed packet,
  // `step(state, null)`) reads as empty, so every field takes its safe default
  // instead of throwing on property access.
  const c = input && typeof input === "object" ? input : {};
  return {
    x: finite(c.x),
    z: finite(c.z),
    jump: c.jump === true,
    sprint: c.sprint === true,
    thrust: unit(c.thrust),
    steer: unit(c.steer),
    lift: unit(c.lift),
    reel: unit(c.reel),
  };
}

export function step(state, input = {}) {
  const command = sanitizeCommand(input);
  const piloting = state.piloting;
  beginShip(state, command);
  const start = passengerStart(state);
  moveShip(state, command, piloting);
  if (finishShip(state, piloting)) movePassenger(state, command, start, piloting);
}

export function beginShip(state, command) {
  const { ship, piloting } = state;
  // Helm cast-off: a new thrust or lift command at the helm leaves the berth
  // through the same unmoor path as the G key, before this tick's trial clock
  // and flight, so the result matches pressing G and then flying. Steering
  // alone stays moored. A command held since the moor does not count: the
  // cast-off arms on a neutral helm tick or a tick with nobody at the helm.
  // A custom hull with no working helm tile has nobody to command it. A helm
  // without positive finite health (healthOf) is broken (detachBroken removes
  // it later in this tick), so it counts as gone here. Likewise a root at 0
  // founders later in this tick, and a foundered ship answers no control.
  if (ship.moored) {
    const held =
      Math.abs(command.thrust) > CAST_OFF_DEADBAND || Math.abs(command.lift) > CAST_OFF_DEADBAND;
    const helm = moduleOf(ship.parts, "helm");
    const helmless = custom(ship.parts) && !(healthOf(helm) > 0);
    const lost = ship.foundered || !(healthOf(ship.parts.hull) > 0);
    if (piloting && held && ship.castOffArmed === true && !helmless && !lost) unmoor(state);
    else ship.castOffArmed = !piloting || !held;
  }
  state.time += DT;
  if (ship.foundered && recoveryDue(state)) recover(state);
  // Advance the trial clock only while a run is under way (left a dock, not yet
  // re-moored). A ship that never docks keeps trialRunning false, so this is
  // inert and existing trials are unaffected.
  if (ship.trialRunning && !ship.moored) ship.trialTime += DT;
}

export function passengerStart({ ship, player: p }) {
  const previousY = p.pos.y;
  const previousFloor = groundAt(p.pos.x, p.pos.z);
  const deckPoint = deckLocal(ship, p.pos);
  return { previousY, previousFloor, deckPoint };
}

export function moveShip(state, command, piloting) {
  const { ship } = state;
  fly(ship, state.time, piloting ? command : {});
  const contact = collide(ship);
  if (contact && contact.speed > IMPACT_SPEED) strike(state, contact);
  dockStrike(state);
}

export function finishShip(state, piloting) {
  const { ship } = state;
  if (ship.impact && state.time >= ship.impact.until) ship.impact = null;
  // Existing debris moves first, so a piece shed this tick keeps its exact
  // launch pose and velocity until the next tick integrates it.
  stepDebris(ship, DT);
  detachBroken(state);
  if (!ship.foundered && !(healthOf(ship.parts.hull) > 0)) founder(state);
  // Helm-tile-lost recovery (roadmap sec 6): a custom hull whose helm tile
  // broke away cannot be steered, so the pilot leaves the helm and is set down
  // on something solid (see recoverPilot).
  if (piloting && custom(ship.parts) && !moduleOf(ship.parts, "helm")) {
    recoverPilot(state);
    return false;
  }
  return true;
}

export function movePassenger(state, command, start, piloting) {
  const { ship, player: p } = state;
  const { jump, reel } = command;
  const { previousY, previousFloor, deckPoint } = start;
  if (p.climb) return climbStep(ship, p);
  if (piloting) {
    p.run.setScalar(0);
    p.pos.copy(deckWorld(ship, station(ship, true)));
    p.vel.copy(velocityAt(ship, p.pos));
    return;
  }
  // A rope whose anchor is gone (the roped part or a ring's sail mount broke
  // away) lets go and keeps the player's velocity, so nothing reads a lost anchor.
  if (p.rope && grappleTarget(ship, p.rope.index) === null) p.rope = null;
  acceleratePassenger(ship, p, deckPoint, command);
  const gravity = p.vel.y < -5 && !p.rope ? 22 : 16;
  p.vel.y = Math.max(-24, p.vel.y - gravity * DT);
  const airborne = !p.grounded;
  p.pos.addScaledVector(p.vel, DT);
  if (p.rope) {
    // The initial short pull lifts a grounded player clear of the deck.
    const line = p.rope;
    const rate = reel || (line.pull > 0 ? -1 : 0);
    line.pull -= DT;
    line.length = Math.max(1.2, Math.min(MAX_RANGE, line.length + rate * DT * 5));
    const point = anchor(ship, line.index);
    constrain(p, point, anchorVelocity(ship, line.index, point));
  }
  const local = deckLocal(ship, p.pos);
  const onDeck = p.grounded && !p.onIsland;
  passengerContact(ship, p, deckPoint, local, onDeck);
  const height = deckHeight(ship.parts, deckPoint, local, ship.bank, onDeck);
  p.grounded = height !== null;
  if (p.grounded) {
    // Project vertically so gravity never slides a passenger across the tilted deck.
    p.pos.y -= (local.y - height) / Math.cos(ship.bank);
    p.vel.y = velocityAt(ship, p.pos).y;
  }
  const floor = groundAt(p.pos.x, p.pos.z);
  const walking = p.onIsland && !jump;
  p.onIsland =
    floor !== null && (walking || (previousY >= (previousFloor ?? floor) && p.pos.y <= floor));
  if (p.onIsland) {
    p.pos.y = floor;
    p.vel.y = 0;
    p.grounded = true;
  }
  // A climb into an island from below stops at the underside; the head cannot pass it.
  if (!p.grounded) {
    const ceiling = ceilingAt(p.pos.x, p.pos.z);
    if (ceiling !== null && p.pos.y + HEAD > ceiling && previousY + HEAD <= ceiling) {
      p.pos.y = ceiling - HEAD;
      p.vel.y = Math.min(p.vel.y, 0);
    }
  }
  if (airborne && p.grounded) {
    p.run.copy(p.vel);
    if (!p.onIsland) p.run.sub(velocityAt(ship, p.pos));
    p.run.y = 0;
    p.run.clampLength(0, 7);
  }
  // A custom hull without a helm has no station to respawn at, so a deep fall
  // sets the player down as a helm loss does.
  if (local.y < -30 && custom(ship.parts) && !moduleOf(ship.parts, "helm")) setDown(state);
  else if (local.y < -30) respawn(state);
  if (p.grounded) p.airJump = true;
}

function acceleratePassenger(ship, p, deckPoint, { x, z, jump, sprint }) {
  const move = new Vector3(x, 0, z).clampLength(0, 1);
  if (p.grounded) {
    // Accelerate relative to the surface. A directional jump gets an immediate push.
    const target = move.multiplyScalar(sprint ? SPRINT_SPEED : RUN_SPEED);
    if (jump && target.lengthSq() > 0) p.run.copy(target);
    else p.run.add(target.sub(p.run).clampLength(0, DT * 38));
    if (p.onIsland) p.vel.copy(p.run);
    else {
      // Follow the same point on a rotating deck, retaining its velocity on takeoff.
      const carried = deckWorld(ship, deckPoint);
      p.vel.subVectors(carried, p.pos).divideScalar(DT).add(p.run);
    }
    if (jump) {
      p.vel.y += 7.5;
      p.grounded = false;
    }
  } else {
    if (p.rope) {
      // Pump across the tether, without pushing outward against a taut line.
      const point = anchor(ship, p.rope.index);
      const radial = p.pos.clone().addScaledVector(up, chest).sub(point);
      if (radial.length() >= p.rope.length - 0.04) move.projectOnPlane(radial.normalize());
      const relative = p.vel.clone().sub(anchorVelocity(ship, p.rope.index, point));
      const along = relative.dot(move);
      p.vel.addScaledVector(move, DT * Math.min(TETHER_STEER, Math.max(0, 10 - along) * 3));
    } else {
      // Limit steering acceleration without removing inherited swing or ship speed.
      const along = p.vel.dot(move);
      p.vel.addScaledVector(move, DT * Math.min(5.5, Math.max(0, 10 - along) * 3));
    }
    p.vel.x *= 1 - DT * 0.06;
    p.vel.z *= 1 - DT * 0.06;
    if (jump && p.airJump && !p.rope) {
      p.vel.y = 7.5;
      p.airJump = false;
    }
  }
}
