import assert from "node:assert/strict";
import test from "node:test";
import * as controls from "../src/grapple-controls.js";

// Only a real touch or pen tap on a ring marker grapples the marker's ring. A
// mouse click on a marker acts on the scene behind it, and a key press on a
// focused marker (a click with detail 0) does nothing.

test("only a touch or pen tap on a ring marker counts as a tap", () => {
  const cases = [
    ["touch tap", { pointerType: "touch", detail: 1 }, true],
    ["pen tap", { pointerType: "pen", detail: 1 }, true],
    ["mouse click", { pointerType: "mouse", detail: 1 }, false],
    ["touch tap, no type on the click", { detail: 1, lastPointerType: "touch" }, true],
    [
      "pen tap, empty type on the click",
      { pointerType: "", detail: 1, lastPointerType: "pen" },
      true,
    ],
    [
      "mouse click after an earlier touch",
      { pointerType: "mouse", detail: 1, lastPointerType: "touch" },
      false,
    ],
    ["mouse click, type only remembered", { detail: 1, lastPointerType: "mouse" }, false],
    ["Enter after a touch", { pointerType: "", detail: 0, lastPointerType: "touch" }, false],
    ["Enter with a touch type", { pointerType: "touch", detail: 0 }, false],
    ["no detail", { pointerType: "touch" }, false],
    ["string detail", { pointerType: "touch", detail: "1" }, false],
    ["NaN detail", { pointerType: "pen", detail: Number.NaN }, false],
    ["negative detail", { pointerType: "pen", detail: -1 }, false],
    ["no pointer at all", { detail: 1 }, false],
    ["unknown type", { pointerType: "stylus", detail: 1 }, false],
    ["non-string type", { pointerType: { toString: () => "touch" }, detail: 1 }, false],
    ["non-string remembered type", { detail: 1, lastPointerType: ["touch"] }, false],
    ["empty object", {}, false],
  ];
  for (const [name, click, want] of cases) assert.equal(controls.markerTap(click), want, name);
  for (const garbage of [undefined, null, 0, "touch", true])
    assert.equal(controls.markerTap(garbage), false, String(garbage));
});
