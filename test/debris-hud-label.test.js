import assert from "node:assert/strict";
import test from "node:test";
import { WIND } from "../src/aero.js";
import { catalog, example } from "../src/hull.js";
import { impactLabel } from "../src/impact-label.js";
import { createState, install, moor, step, toggleHelm, unmoor } from "../src/sim.js";
import { islands } from "../src/terrain.js";

// The HUD names the struck part from ship.impact for the impact display time,
// also after the part broke away. Rule: the label never throws, names the
// struck type, and says "lost" exactly while the part is gone. Fixed inputs
// only. Split from debris-long-run.test.js so node runs the two in parallel.

test("a strike that breaks a part keeps a sound HUD label for the whole display", () => {
  const state = createState();
  state.ship.wind.set(WIND.x, 0, WIND.z);
  moor(state);
  install(state, example(false), true);
  toggleHelm(state);
  unmoor(state);
  const rock = islands[1];
  let steer = 0;
  let lift = 0;
  let lostLabels = 0;
  for (let t = 0; t < 3600 && lostLabels < 30; t++) {
    // A coarse ram: steer for the island at full thrust, re-aimed every 6 ticks.
    if (t % 6 === 0) {
      const { pos, yaw } = state.ship;
      const e = Math.atan2(rock.z - pos.z, rock.x - pos.x) + yaw;
      steer = Math.abs(Math.sin(e)) < 0.05 && Math.cos(e) > 0 ? 0 : Math.sin(e) >= 0 ? 1 : -1;
      lift = pos.y > rock.y + 0.5 ? -1 : pos.y < rock.y - 0.5 ? 1 : 0;
    }
    step(state, { thrust: 1, steer, lift });
    const { impact, parts } = state.ship;
    if (!impact) continue;
    const label = impactLabel(impact, parts);
    const gone = !Object.hasOwn(parts, impact.part);
    assert.equal(label.endsWith(" lost"), gone, `tick ${t}: "${label}"`);
    assert.ok(label.includes(catalog[impact.type]?.name ?? impact.part), `tick ${t}: "${label}"`);
    if (gone) lostLabels++;
  }
  assert.ok(lostLabels >= 30, "fixture: a broken part stays on the HUD for 30 ticks");
});
