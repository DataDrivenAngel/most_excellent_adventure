import assert from "node:assert/strict";
import test from "node:test";
import { cell, example, piece } from "../src/hull.js";
import { impactLabel } from "../src/impact-label.js";
import { damage, starter, stats } from "../src/parts.js";
import { createState, install, moor, step, toggleHelm, unmoor } from "../src/sim.js";
import { Vector3 } from "../vendor/three.core.min.js";

// A part's health that is not a finite number (NaN, Infinity, null, a missing
// field, a string from a corrupt record) counts as 0 wherever health feeds a
// number, so it can never turn ship state into NaN. A bad placed part breaks and
// leaves as debris; the root keel or hull stays. Every run is deterministic.

const BAD = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, null, undefined, "50"];
const INPUT = { thrust: 1, lift: 1, steer: 0.3 };
const TICKS = 120;

// The starter with a deck tile, a placed engine and a lift pod beside the core.
function starterHull() {
  const parts = starter();
  parts[cell(0, 2)] = piece("tile", 0, 2);
  parts[cell(-1, 2)] = piece("cruise", -1, 2);
  parts[cell(1, 2)] = piece("lift", 1, 2);
  return parts;
}

// The wide example hull with a lift pod added.
function wideHull() {
  const parts = example(true);
  parts[cell(0, 3)] = piece("lift", 0, 3);
  return parts;
}

const HULLS = {
  starter: {
    build: starterHull,
    ids: ["hull", "mast", "port", cell(0, 2), cell(-1, 2), cell(1, 2)],
  },
  "example(true)": {
    build: wideHull,
    ids: ["hull", cell(0, 1), cell(-2, 3), cell(0, 3), cell(-2, 0)],
  },
};

// A piloted ship cast off from the home berth, with one part's health set bad.
function piloted(build, id, bad) {
  const s = createState();
  install(s, build(), true);
  assert.equal(moor(s), true);
  unmoor(s);
  toggleHelm(s);
  assert.equal(s.piloting, true);
  s.ship.parts[id].health = bad;
  return s;
}

// Every number reachable from `value` is finite, except the bad health that
// was put there on purpose (`skip`, a part record).
function assertFinite(value, label, skip, path = "state") {
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value), `${label}: ${path} is ${value}`);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (value === skip && key === "health") continue;
    assertFinite(child, label, skip, `${path}.${key}`);
  }
}

// A fresh state rebuilt from the plain JSON of `s`, as a save or a network
// snapshot would carry it.
function revive(s) {
  const json = JSON.parse(JSON.stringify(s));
  const copy = createState();
  copy.time = json.time;
  copy.piloting = json.piloting;
  for (const side of ["ship", "player"]) {
    for (const [key, value] of Object.entries(json[side])) {
      const into = copy[side][key];
      if (into instanceof Vector3) into.set(value.x, value.y, value.z);
      else copy[side][key] = value;
    }
  }
  return copy;
}

for (const [name, { build, ids }] of Object.entries(HULLS)) {
  for (const id of ids) {
    for (const bad of BAD) {
      const label = `${name} ${id} health ${typeof bad === "string" ? `"${bad}"` : bad}`;

      test(`${label}: every number stays finite and a placed part leaves as debris`, () => {
        const s = piloted(build, id, bad);
        const part = s.ship.parts[id];
        const placed = id !== "hull" && part.x !== undefined;
        for (let i = 0; i < TICKS; i++) {
          step(s, INPUT);
          assertFinite(s, `${label} tick ${i + 1}`, part);
          if (i === 0 && placed) {
            assert.equal(Object.hasOwn(s.ship.parts, id), false, `${label}: still fitted`);
            assert.ok(
              s.ship.debris.some((d) => d.type === part.type),
              `${label}: no ${part.type} debris`,
            );
          }
        }
        assert.ok(Object.hasOwn(s.ship.parts, "hull"), `${label}: root lost`);
        assert.equal(Object.hasOwn(s.ship.parts, id), !placed);
      });

      test(`${label}: a JSON round trip continues identically`, () => {
        for (const at of [0, 1, 60]) {
          const s = piloted(build, id, bad);
          for (let i = 0; i < at; i++) step(s, INPUT);
          const copy = revive(s);
          for (let i = at; i < TICKS; i++) {
            step(s, INPUT);
            step(copy, INPUT);
          }
          assert.equal(
            JSON.stringify(copy),
            JSON.stringify(s),
            `${label}: diverged after tick ${at}`,
          );
        }
      });
    }
  }
}

test("bad health runs are deterministic", () => {
  const run = () => {
    const s = piloted(wideHull, "hull", Number.NaN);
    for (let i = 0; i < TICKS; i++) step(s, INPUT);
    return JSON.stringify(s);
  };
  assert.equal(run(), run());
});

// The numbers a bad health feeds directly: hull statistics, a strike's damage
// and the HUD's impact percentage all read it as 0.
for (const [name, { build, ids }] of Object.entries(HULLS)) {
  for (const id of ids) {
    for (const bad of BAD) {
      const label = `${name} ${id} health ${typeof bad === "string" ? `"${bad}"` : bad}`;

      test(`${label}: statistics, damage and the impact label read it as 0`, () => {
        const zero = build();
        zero[id].health = 0;
        const parts = build();
        parts[id].health = bad;
        assert.deepEqual(stats(parts), stats(zero));
        damage(parts, { part: id, speed: 10 });
        assert.equal(parts[id].health, 0);
        const impact = { part: id, speed: 10, type: parts[id].type, health: bad, dock: null };
        assert.match(impactLabel(impact, parts), / 0%$/);
      });
    }
  }
}

// The helm cast-off reads the helm tile's health the same way: a bad value is a
// broken helm, which leaves later in the tick, so a held throttle at the berth
// casts nobody off. A healthy helm still casts off.
test("a helm with bad health does not cast off from the berth", () => {
  for (const health of [...BAD, 100]) {
    const label = `helm health ${String(health)}`;
    const s = createState();
    install(s, example(false), true);
    assert.equal(moor(s), true);
    toggleHelm(s);
    step(s, {});
    assert.equal(s.ship.castOffArmed, true, label);
    const helm = Object.values(s.ship.parts).find((p) => p.type === "helm");
    helm.health = health;
    const berth = s.ship.pos.clone();
    step(s, { thrust: 1 });
    if (health === 100) {
      assert.equal(s.ship.moored, null, `${label}: stayed moored`);
      continue;
    }
    assert.notEqual(s.ship.moored, null, `${label}: cast off`);
    assert.equal(s.ship.trialRunning, false, label);
    for (let i = 0; i < 120; i++) step(s, { thrust: 1 });
    assert.ok(s.ship.pos.distanceTo(berth) < 1e-9, `${label}: left its berth`);
  }
});
