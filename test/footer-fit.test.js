import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

// Above the width where the footer wraps its hints onto two rows, a hint that
// does not fit must drop out of sight rather than push the clock off-screen.
// The clipping rule must start exactly one pixel above the wrap rule: any
// lower and it hides the second row of the wrapped footer, any higher and the
// widths in between overflow again. Rows must stack from the top and each hint
// must fill the footer's height, so a hint that wraps lands wholly below the
// clipped box instead of showing half of a second row.

const css = readFileSync(resolve(import.meta.dirname, "..", "style.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

function mediaBlocks(source) {
  const blocks = [];
  for (const match of source.matchAll(/@media([^{]*)\{/g)) {
    let depth = 1;
    let end = match.index + match[0].length;
    while (depth > 0 && end < source.length) {
      if (source[end] === "{") depth++;
      else if (source[end] === "}") depth--;
      end++;
    }
    blocks.push({
      query: match[1].trim(),
      body: source.slice(match.index + match[0].length, end - 1),
    });
  }
  return blocks;
}

function rule(body, wanted) {
  for (const [, selector, declarations] of body.matchAll(/([^{}]+)\{([^}]*)\}/g))
    if (selector.split(",").some((s) => s.trim() === wanted)) return declarations;
  return null;
}

const declares = (declarations, property, value) =>
  new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*${value}\\s*(?:;|$)`).test(declarations ?? "");

function wrapWidth() {
  for (const { query, body } of mediaBlocks(css)) {
    const width = query.match(/^\(max-width:\s*(\d+)px\)$/)?.[1];
    if (width && declares(rule(body, "footer"), "flex-wrap", "wrap")) return Number(width);
  }
  return null;
}

function clipBlock() {
  for (const { query, body } of mediaBlocks(css)) {
    const width = query.match(/^\(min-width:\s*(\d+)px\)$/)?.[1];
    const footer = rule(body, "footer");
    if (width && declares(footer, "overflow", "hidden") && declares(footer, "flex-wrap", "wrap"))
      return { width: Number(width), body, footer };
  }
  return null;
}

test("the footer wraps its hints below one width", () => {
  assert.ok(wrapWidth(), "no (max-width) rule wraps the footer");
});

test("above that width the footer clips a hint that does not fit", () => {
  assert.equal(clipBlock()?.width, wrapWidth() + 1);
});

test("where the footer clips, it has no side padding", () => {
  // With side padding the hints wrap a few pixels before one row would
  // overflow the taskbar, so a hint that fits on the row would be hidden.
  assert.ok(declares(clipBlock()?.footer, "padding", "0"));
});

test("where the footer clips, each hint fills its height from the top", () => {
  const block = clipBlock();
  assert.ok(declares(block?.footer, "align-content", "flex-start"), "rows do not start at the top");
  assert.ok(declares(rule(block?.body ?? "", "footer > span"), "height", "100%"));
});
