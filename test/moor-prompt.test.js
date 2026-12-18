import assert from "node:assert/strict";
import test from "node:test";
import { createState, moor, mooringCheck, step, unmoor } from "../src/sim.js";
import { docks } from "../src/terrain.js";

// The module may not exist yet; load it softly so each row fails on its own.
const words = await import("../src/moor-prompt.js").catch(() => ({}));

const home = docks[0];

// Offsets run south of dock 0 (toward -z): island 0's shore is in reach east,
// west and north of the dock, and these rows are about the dock alone.
function helm(dx, dy, speed = 0) {
  const s = createState();
  s.ship.pos.set(home.x, home.y + dy, home.z - dx);
  s.ship.vel.set(speed, 0, 0);
  s.piloting = true;
  return s;
}

function prompt(state, touch) {
  return words.mooringPrompt(state, mooringCheck(state), touch);
}

test("at the helm and moored, the prompt says how to cast off", () => {
  const s = helm(0, 0);
  assert.equal(moor(s), true);
  step(s, {}); // a neutral helm tick arms the throttle cast-off
  assert.equal(prompt(s, false), "G · Cast off (or throttle up)");
  assert.equal(prompt(s, true), "Throttle up to cast off");
});

test("while keys from the approach are still held, the prompt offers only G", () => {
  const s = helm(0, 0);
  assert.equal(moor(s), true);
  step(s, { thrust: 1 });
  assert.notEqual(s.ship.moored, null);
  assert.equal(prompt(s, false), "G · Cast off");
  assert.equal(prompt(s, true), "Let go, then throttle up to cast off");
});

test("at the helm, slow and in reach of a dock, the prompt offers to moor", () => {
  const s = helm(2, 1, 1);
  assert.equal(prompt(s, false), "G · Moor");
  assert.equal(prompt(s, true), "Moor");
});

test("near a dock but failing the check, the prompt says why", () => {
  const cases = [
    [helm(0, 6), "Too high to moor"],
    [helm(0, -6), "Too low to moor"],
    [helm(home.r + 1, 0), "Closer to moor"],
    [helm(3 * home.r, 0), "Closer to moor"], // about three radii, inclusive
  ];
  for (const [state, text] of cases) {
    assert.equal(prompt(state, false), text);
    assert.equal(prompt(state, true), text);
  }
});

test("beyond three dock radii there is no prompt", () => {
  assert.equal(prompt(helm(3 * home.r + 0.5, 0), false), null);
  assert.equal(prompt(helm(20, 0, 9), true), null);
});

test("away from the helm there is no prompt, moored or not", () => {
  const near = helm(0, 0);
  near.piloting = false;
  assert.equal(prompt(near, false), null);
  assert.equal(moor(near), true);
  assert.equal(prompt(near, true), null);
});

test("with no dock to measure there is no prompt", () => {
  const s = helm(0, 0);
  s.ship.pos.x = Number.NaN;
  assert.equal(prompt(s, false), null);
});

test("the touch button reads Cast off when moored and Moor when the check is ok", () => {
  const moored = helm(0, 0);
  moor(moored);
  assert.equal(words.mooringButton(moored, mooringCheck(moored)), "Cast off");
  const ready = helm(1, 0, 1);
  assert.equal(words.mooringButton(ready, mooringCheck(ready)), "Moor");
});

test("the touch button hides when the check fails or the pilot is off the helm", () => {
  for (const state of [helm(0, 0, 3.5), helm(0, 6), helm(home.r + 1, 0), helm(50, 0)]) {
    assert.equal(words.mooringButton(state, mooringCheck(state)), null);
  }
  const deck = helm(0, 0);
  moor(deck);
  deck.piloting = false;
  assert.equal(words.mooringButton(deck, mooringCheck(deck)), null);
});

test("too fast, the prompt names the brake: S on keys, the stick pulled back on touch", () => {
  // At the helm, S and the touch stick pulled down both give thrust -1.
  const s = helm(0, 0, 3.5);
  assert.equal(prompt(s, false), "Too fast to moor · S brakes");
  assert.equal(prompt(s, true), "Too fast to moor · pull back to brake");
});

// The refusal hints: every prompt that says why a moor would fail.
const refusal = (text) => /^(Too fast|Too high|Too low|Closer)/.test(text ?? "");

// The prompt as it reads for a ship that never berthed: the same state with no
// dock contact episode.
function arrivalPrompt(state, check, touch) {
  const ship = { ...state.ship, dockContact: null };
  return words.mooringPrompt({ ...state, ship }, check, touch);
}

// Moored at a dock and armed, then cast off by throttle or by G, then held at
// `thrust` for `ticks` ticks (or thrust(t) when it is a function); calls
// visit(state, t) after every tick.
function castOff(dock, how, thrust, ticks, visit, plan = () => thrust) {
  const s = createState();
  s.ship.pos.set(dock.x, dock.y, dock.z);
  assert.equal(moor(s), true);
  s.piloting = true;
  step(s, {});
  if (how === "G") unmoor(s);
  for (let t = 0; t < ticks; t++) {
    step(s, { thrust: plan(t) });
    visit(s, t);
  }
}

test("after a cast-off no refusal hint shows until the berthed episode closes", () => {
  for (const [i, dock] of docks.entries())
    for (const how of ["throttle", "G"])
      for (const thrust of [1, -1]) {
        const label = `dock ${i} cast off by ${how}, thrust ${thrust}`;
        let hidden = 0;
        let closedAt = null;
        castOff(dock, how, thrust, 600, (s, t) => {
          assert.equal(s.ship.moored, null, `${label} tick ${t}: moored`);
          const check = mooringCheck(s);
          const open = s.ship.dockContact?.berthed === true;
          if (!open && closedAt === null) closedAt = t;
          for (const touch of [false, true]) {
            const shown = words.mooringPrompt(s, check, touch);
            const before = arrivalPrompt(s, check, touch);
            if (open) {
              assert.ok(!refusal(shown), `${label} tick ${t}: "${shown}" while leaving`);
              if (refusal(before)) hidden++;
              else assert.equal(shown, before, `${label} tick ${t}`);
            } else {
              assert.equal(shown, before, `${label} tick ${t}: after the episode closed`);
            }
          }
        });
        assert.ok(closedAt !== null, `${label}: the episode never closed`);
        assert.ok(hidden > 0, `${label}: no hint was held back, so the case proves nothing`);
      }
});

test("a ship that never berthed at the dock gets the refusal hints", () => {
  const struck = helm(0, 0, 3.5);
  struck.ship.dockContact = { dock: 0, clear: 0, struck: 3.5, berthed: false };
  assert.equal(prompt(struck, false), "Too fast to moor · S brakes");
  const otherDock = helm(home.r + 1, 0);
  otherDock.ship.dockContact = { dock: 1, clear: 0, struck: 0, berthed: true };
  assert.equal(prompt(otherDock, false), "Closer to moor");
  assert.equal(prompt(otherDock, true), "Closer to moor");
});

test("while leaving a berth, a check that passes still offers to moor", () => {
  let offered = 0;
  castOff(home, "G", 0, 20, (s) => {
    assert.equal(s.ship.dockContact?.berthed, true);
    s.ship.vel.set(1, 0, 0);
    const check = mooringCheck(s);
    assert.equal(check.ok, true);
    assert.equal(words.mooringPrompt(s, check, false), "G · Moor");
    assert.equal(words.mooringPrompt(s, check, true), "Moor");
    assert.equal(words.mooringButton(s, check), "Moor");
    offered++;
  });
  assert.equal(offered, 20);
});

// Closing on the cast-off dock: the horizontal velocity has a component toward
// the dock point. Only then do the held hints come back.
const closing = (s, dock) =>
  s.ship.vel.x * (dock.x - s.ship.pos.x) + s.ship.vel.z * (dock.z - s.ship.pos.z) > 0;

test("coming back fast into the berth just left, the brake hint shows", () => {
  let fastClosing = 0;
  let heldLeaving = 0;
  castOff(
    home,
    "throttle",
    1,
    400,
    (s, t) => {
      const check = mooringCheck(s);
      const open = s.ship.dockContact?.berthed === true;
      for (const touch of [false, true]) {
        const shown = words.mooringPrompt(s, check, touch);
        if (open && closing(s, home) && check.kind === "dock" && check.reason === "fast") {
          const brake = touch
            ? "Too fast to moor · pull back to brake"
            : "Too fast to moor · S brakes";
          assert.equal(shown, brake, `tick ${t}, ${check.speed} m/s`);
          if (!touch) fastClosing++;
        }
        if (open && !closing(s, home) && refusal(arrivalPrompt(s, check, touch))) {
          assert.equal(shown, null, `tick ${t}: a hint while leaving`);
          heldLeaving++;
        }
      }
    },
    (t) => (t < 40 ? 1 : -1),
  );
  assert.ok(fastClosing > 10, `${fastClosing} fast closing ticks in the berth`);
  assert.ok(heldLeaving > 0, "nothing was held while leaving");
});

test("at exactly zero speed toward the dock just left, the hints stay held", () => {
  castOff(home, "G", 0, 1, (s) => {
    assert.equal(s.ship.dockContact?.berthed, true);
    s.ship.pos.y = home.y + 5;
    for (const vel of [
      [0, 0, 0],
      [1, 0, 0],
      [0, -2, 0],
    ]) {
      s.ship.vel.set(...vel);
      const check = mooringCheck(s);
      assert.equal(check.reason, "height");
      assert.equal(words.mooringPrompt(s, check, false), null, `vel ${vel}`);
    }
    s.ship.pos.z = home.z - 1;
    s.ship.vel.set(0, 0, 0.01);
    assert.equal(words.mooringPrompt(s, mooringCheck(s), false), "Too high to moor");
  });
});
