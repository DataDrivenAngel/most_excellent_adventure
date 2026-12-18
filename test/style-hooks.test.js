import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

// The builder flags states such as an overloaded lift readout or a loose
// section by setting a CSS class. A class with no style rule changes nothing on
// screen, so the warning silently disappears.

const repositoryRoot = resolve(import.meta.dirname, "..");
const read = (file) => readFileSync(resolve(repositoryRoot, file), "utf8");

function classHooks(source) {
  const ids = new Map();
  for (const [, element, id] of source.matchAll(/(\w+)\.id = "([\w-]+)"/g)) ids.set(element, id);
  const hooks = new Map();
  for (const [, element, name] of source.matchAll(
    /(\w+)\.classList\.(?:add|toggle)\(\s*"([\w-]+)"/g,
  )) {
    const id = ids.get(element) ?? null;
    hooks.set(`${id}.${name}`, { name, id });
  }
  return [...hooks.values()];
}

// Selectors of every style rule, including rules nested in @media blocks.
// Nested style rules (`#a { &.over {} }`) are not understood; style.css does
// not use CSS nesting.
function selectors(css) {
  const found = [];
  const stack = [];
  let prelude = "";
  for (const char of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    const inRule = stack.at(-1) === "rule";
    if (char === "{") {
      const head = prelude.trim();
      const kind = inRule ? "rule" : head.startsWith("@") ? "at" : "rule";
      if (!inRule && kind === "rule") found.push(...head.split(",").map((s) => s.trim()));
      stack.push(kind);
      prelude = "";
    } else if (char === "}") {
      stack.pop();
      prelude = "";
    } else if (char === ";" && !inRule) prelude = "";
    else if (!inRule) prelude += char;
  }
  return found;
}

// True when one compound selector targets an element with the class (and id).
// A class inside :not(...) excludes the element and one inside :has(...) styles
// its parent, so neither counts.
// Not understood: nested :has() or :not(), attribute class matches ([class~=]),
// and a comma inside a functional pseudo-class (div:not(.a, .over) counts as
// styling .over, because selectors() splits on every comma).
function styles(selector, { name, id }) {
  const plain = selector
    .replace(/\[[^\]]*\]/g, "[]")
    .replace(/"[^"]*"|'[^']*'/g, '""')
    .replace(/:(?:not|has)\([^()]*\)/g, "");
  const has = (token, part) => new RegExp(`${token}(?![\\w-])`).test(part);
  return plain
    .split(/\s*[\s>+~]\s*/)
    .some((part) => has(`\\.${name}`, part) && (id === null || has(`#${id}`, part)));
}

const unstyled = (css, hooks) => {
  const all = selectors(css);
  return hooks.filter((hook) => !all.some((selector) => styles(selector, hook)));
};

test("the scan finds the classes the builder sets and the element ids", () => {
  const source =
    'out.id = "liftReadout"; out.classList.toggle("over", x); b.classList.add( "tail");';
  assert.deepEqual(classHooks(source), [
    { name: "over", id: "liftReadout" },
    { name: "tail", id: null },
  ]);
});

test("the scan reads rules inside @media blocks", () => {
  const css = "@media (max-width: 820px) { #a .loose { color: red } .tail { x: y } }";
  assert.deepEqual(selectors(css), ["#a .loose", ".tail"]);
  const hooks = [
    { name: "loose", id: null },
    { name: "tail", id: null },
  ];
  assert.deepEqual(unstyled(css, hooks), []);
});

test("a rule counts only when it targets the element that gets the class", () => {
  const over = [{ name: "over", id: "liftReadout" }];
  assert.deepEqual(unstyled(".tooltip .over { x: y }", over), over);
  assert.deepEqual(unstyled('a[href$=".over"] { x: y }', over), over);
  assert.deepEqual(unstyled("#liftReadout .over { x: y }", over), over);
  assert.deepEqual(unstyled("/* #liftReadout.over {} */ .x { y: z }", over), over);
  assert.deepEqual(unstyled("#yard #liftReadout.over:hover { x: y }", over), []);
  assert.deepEqual(unstyled(".over#liftReadout { x: y }", over), []);
  assert.deepEqual(unstyled("#liftReadout.overload { x: y }", over), over);
  assert.deepEqual(unstyled("#liftReadout:not(.over) { x: y }", over), over);
  assert.deepEqual(unstyled("#liftReadout.over:not(.tail) { x: y }", over), []);
  assert.deepEqual(unstyled("#liftReadout:has(.over) { x: y }", over), over);
});

test("every class the builder sets has a style rule", () => {
  const hooks = classHooks(read("src/builder.js"));
  assert.ok(hooks.length > 0, "found no classList calls in src/builder.js");
  const missing = unstyled(read("style.css"), hooks).map(({ name, id }) =>
    id ? `#${id}.${name}` : `.${name}`,
  );
  assert.deepEqual(missing, [], `classes with no rule in style.css: ${missing.join(", ")}`);
});
