import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

// The builder flags states such as an overloaded lift readout or a loose
// section by setting a CSS class. A class with no style rule changes nothing on
// screen, so the warning silently disappears.

const repositoryRoot = resolve(import.meta.dirname, "..");
const read = (file) => readFileSync(resolve(repositoryRoot, file), "utf8");

function classesSetBy(source) {
  const found = new Set();
  for (const match of source.matchAll(/classList\.(?:add|toggle)\(\s*"([\w-]+)"/g))
    found.add(match[1]);
  return [...found].sort();
}

function styledClasses(css) {
  const selectors = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{[^}]*\}/g, ",");
  return new Set([...selectors.matchAll(/\.([\w-]+)/g)].map((match) => match[1]));
}

test("the scan finds the classes the builder sets", () => {
  assert.deepEqual(classesSetBy('a.classList.toggle("over", x); b.classList.add( "tail");'), [
    "over",
    "tail",
  ]);
  const styled = styledClasses(
    "/* .ghost */ #grid .tail { color: #fff; } a.over:hover { top: 0.5em; }",
  );
  assert.ok(styled.has("tail") && styled.has("over"));
  assert.ok(!styled.has("ghost") && !styled.has("5em"));
});

test("every class the builder sets has a style rule", () => {
  const styled = styledClasses(read("style.css"));
  const classes = classesSetBy(read("src/builder.js"));
  assert.ok(classes.length > 0, "found no classList calls in src/builder.js");
  const unstyled = classes.filter((name) => !styled.has(name));
  assert.deepEqual(unstyled, [], `classes with no rule in style.css: ${unstyled.join(", ")}`);
});
