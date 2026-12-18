import assert from "node:assert/strict";
import test from "node:test";

// The touch grapple button names what a press does now, as the footer does:
// on a rope it reads Switch while a new target is aimed at, not always Release.
// A minimal stand-in for the three buttons and the stick touch.js looks up.

function fakeDom() {
  const element = () => ({
    dataset: {},
    textContent: "",
    style: {},
    firstElementChild: { style: {} },
  });
  const buttons = [element(), element(), element()];
  globalThis.document = {
    getElementById: () => element(),
    querySelectorAll: () => buttons,
  };
  return buttons;
}

test("the touch grapple button shows the label it is given", async () => {
  const buttons = fakeDom();
  const { setupTouch } = await import("../src/touch.js");
  const touch = setupTouch(
    () => {},
    () => {},
  );
  const grapple = () => buttons.find((b) => b.dataset.code === "KeyF");

  touch.show("rope", "Switch");
  assert.equal(grapple().textContent, "Switch");
  touch.show("rope", "Release");
  assert.equal(grapple().textContent, "Release");
  touch.show("deck", "Grapple");
  assert.equal(grapple().textContent, "Grapple");
  touch.show("flight", "Grapple");
  assert.equal(grapple(), undefined, "no grapple button at the helm");
  assert.deepEqual(
    buttons.map((b) => b.textContent),
    ["Rise", "Sink", "Leave helm"],
  );
  delete globalThis.document;
});
