import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createState, moor } from "../src/sim.js";

const buoy = await import("../src/buoy.js").catch(() => ({}));

// The navigation buoy the helm readout measures speed made good (VMG) toward.
// One pure module holds its position and its drawn parts as plain data, so the
// mark on screen and the point the readout measures cannot drift apart. The
// module is loaded softly, so each test fails on its own assertion while it is
// missing.

// Camera height (m) above the player's feet, from the camera code in game.js.
const EYE_HEIGHT = 1.62;
// Two colours read as clearly different when their RGB distance is at least this.
const CLEARLY_DIFFERENT = 160;
// The whole mark stands between these heights (m), bottom to top.
const MIN_HEIGHT = 3;
const MAX_HEIGHT = 5;

const rgb = (c) => [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff];
const distance = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));
const redOrange = (c) => {
  const [r, g, b] = rgb(c);
  return r >= 0xc0 && g <= 0x80 && b <= 0x60;
};
const bottom = (part) => part.y - part.height / 2;
const top = (part) => part.y + part.height / 2;
const parts = () => buoy.buoyParts?.() ?? [];
const ofKind = (kind) => parts().filter((p) => p.kind === kind);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test("the buoy point is the plain point the VMG readout and playtest guide use", () => {
  assert.deepEqual(buoy.BUOY, { x: 1, y: 0, z: -30 });
  assert.ok(Object.isFrozen(buoy.BUOY), "the shared position cannot be changed by a reader");
  assert.deepEqual(JSON.parse(JSON.stringify(buoy.BUOY)), buoy.BUOY);
});

test("every part is plain data with finite, positive sizes", () => {
  const list = parts();
  assert.ok(list.length >= 4, "a body, a staff, a top mark and a reason it stays up");
  for (const part of list) {
    assert.equal(typeof part.kind, "string");
    assert.ok(["cylinder", "sphere"].includes(part.shape), `${part.kind} shape ${part.shape}`);
    assert.ok(Number.isFinite(part.y), `${part.kind} offset`);
    assert.ok(Number.isFinite(part.radius) && part.radius > 0, `${part.kind} radius`);
    assert.ok(Number.isFinite(part.height) && part.height > 0, `${part.kind} height`);
    if (part.shape === "sphere") near(part.height, 2 * part.radius);
    assert.ok(Number.isInteger(part.color) && part.color >= 0 && part.color <= 0xffffff);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(list)), list);
});

test("each call returns fresh parts, so no reader can change the next one", () => {
  const first = parts();
  first.length = 0;
  assert.ok(parts().length > 0);
  assert.notEqual(buoy.buoyParts?.(), buoy.buoyParts?.());
});

test("the float body is stacked bands in two clearly different colours, one red", () => {
  const bands = ofKind("band");
  assert.ok(bands.length >= 2, `${bands.length} bands`);
  for (let i = 1; i < bands.length; i++) {
    near(bottom(bands[i]), top(bands[i - 1]));
    near(bands[i].radius, bands[0].radius);
    assert.ok(
      distance(bands[i].color, bands[i - 1].color) >= CLEARLY_DIFFERENT,
      `band ${i} colour`,
    );
  }
  assert.ok(
    bands.some((b) => redOrange(b.color)),
    "the red buoy stays red",
  );
});

test("the body holds the measured point, so VMG measures toward the drawn mark", () => {
  const bands = ofKind("band");
  assert.ok(bands.length > 0);
  assert.ok(bottom(bands[0]) < 0 && top(bands.at(-1)) > 0);
});

test("a thin staff stands on the body and carries a top mark above eye height", () => {
  const bands = ofKind("band");
  const [staff] = ofKind("staff");
  const [mark] = ofKind("topMark");
  assert.ok(bands.length > 0 && staff && mark, "body, staff and top mark");
  const body = top(bands.at(-1));
  near(bottom(staff), body);
  assert.ok(staff.radius * 4 <= bands[0].radius, "the staff is thin beside the body");
  assert.ok(bottom(mark) >= top(staff) - 1e-9, "the top mark sits on the staff head");
  // At the home dock the deck is level with the buoy point, so a top mark above
  // the helmsman's eye shows over any rail lower than the eye.
  const s = createState();
  assert.equal(moor(s), true);
  const eye = s.player.pos.y + EYE_HEIGHT;
  assert.ok(buoy.BUOY.y + mark.y > eye, `top mark centre ${mark.y} not above eye ${eye}`);
});

test("a balloon on a line above the top mark is what holds it up in open sky", () => {
  const [mark] = ofKind("topMark");
  const [line] = ofKind("line");
  const [balloon] = ofKind("balloon");
  assert.ok(mark && line && balloon, "top mark, line and balloon");
  near(bottom(line), top(mark));
  near(bottom(balloon), top(line));
  assert.ok(line.radius < mark.radius);
});

test("the whole mark is 3 to 5 m tall", () => {
  const list = parts();
  assert.ok(list.length > 0);
  const height = Math.max(...list.map(top)) - Math.min(...list.map(bottom));
  assert.ok(height >= MIN_HEIGHT && height <= MAX_HEIGHT, `height ${height}`);
});

// Source with its comments removed, so a commented-out line cannot satisfy a
// check. A "//" inside a string literal would be cut too; game.js has none.
function code(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

const count = (text, pattern) => text.match(new RegExp(pattern, "g"))?.length ?? 0;

test("comments do not count as code", () => {
  const text = code("a(); // b();\n/* c();\n d(); */ e();");
  assert.match(text, /a\(\)/);
  assert.match(text, /e\(\)/);
  assert.doesNotMatch(text, /b\(|c\(|d\(/);
});

test("game.js draws the buoy only through buoy-view.js and measures toward BUOY", () => {
  const source = code(readFileSync(resolve(import.meta.dirname, "../src/game.js"), "utf8"));
  assert.match(source, /import\s*\{\s*BUOY\s*\}\s*from\s*"\.\/buoy\.js"/);
  assert.match(source, /import\s*\{\s*makeBuoyView\s*\}\s*from\s*"\.\/buoy-view\.js"/);
  // The view is added straight to the scene, so game.js holds no reference to move it.
  assert.match(source, /scene\.add\(makeBuoyView\(\)\)/);
  assert.equal(count(source, "\\bmakeBuoyView\\b"), 2, "imported and called once");
  assert.match(source, /speedMadeGood\(ship\.vel, ship\.pos, BUOY\)/);
  assert.equal(count(source, "\\bBUOY\\b"), 2, "BUOY is imported and used only by the VMG call");
  assert.doesNotMatch(source, /\bbuoyParts\b/);
  assert.doesNotMatch(source, /\bbuoy\.position\b/);
  assert.doesNotMatch(source, /Vector3\(\s*1(?:\.0*)?\s*,\s*0(?:\.0*)?\s*,\s*-/);
  assert.doesNotMatch(source, /-\s*30(?!\d)/, "no copy of the buoy's z");
});
