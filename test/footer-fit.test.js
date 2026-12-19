import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

// Above the width where the footer wraps its hints onto two rows, a hint that
// does not fit must drop out of sight rather than push the clock off-screen:
// the footer wraps, its rows stack from the top, it clips, it has no side
// padding (so a hint wraps only where the row would overflow) and each hint
// fills the footer's height (so a wrapped hint lands wholly in the clipped
// part). Its size in the taskbar row stays as the sheet sets it today: it
// grows and shrinks from a zero basis (flex: 1), no minimum or maximum width,
// no width, and it stays in the row (position static). At and below that
// width the footer keeps its two centred rows.
//
// The test resolves the cascade for each footer in index.html and its hint
// spans at a fixed list of widths and at every width the sheet's own width
// conditions name, one below and one above, as a browser would: every
// top-level rule and every media block in source order, `!important`,
// specificity, then order.
// A media feature other than the width (height, pointer, orientation) is a
// switch: the test lists every such feature by evaluating every part of every
// media query, skipping none, then resolves the cascade with each combination
// of them on and off, and the result must hold in every combination.
//
// Known limits, as they need a layout engine: the widths of the hints
// themselves (font size, gaps, key caps), the footer's margins and box
// sizing, and the taskbar and the footer's neighbours in it. A set `width`
// is rejected although a zero flex basis makes it change nothing.

const root = resolve(import.meta.dirname, "..");
const STYLE = readFileSync(resolve(root, "style.css"), "utf8");
const HTML = readFileSync(resolve(root, "index.html"), "utf8");

const VOID = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);

// Elements as index.html writes them. The game toggles `hidden` at run time,
// so it is dropped here: the layout that matters is the one shown.
function parseHtml(html) {
  const doc = { tag: "#document", attrs: {}, classes: [], children: [], parent: null };
  let node = doc;
  const source = html.replace(/<!--[\s\S]*?-->/g, "");
  for (const [, close, name, rest] of source.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g)) {
    const tag = name.toLowerCase();
    if (close) {
      while (node !== doc && node.tag !== tag) node = node.parent;
      if (node !== doc) node = node.parent;
      continue;
    }
    const attrs = {};
    for (const [, key, , a, b, c] of rest.matchAll(
      /([^\s=/]+)(\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g,
    ))
      attrs[key.toLowerCase()] = a ?? b ?? c ?? "";
    delete attrs.hidden;
    const element = {
      tag,
      attrs,
      classes: (attrs.class ?? "").split(/\s+/).filter(Boolean),
      children: [],
      parent: node,
    };
    node.children.push(element);
    if (!VOID.has(tag) && !rest.trim().endsWith("/")) node = element;
  }
  return doc;
}

function all(node, test) {
  const found = [];
  for (const child of node.children) {
    if (test(child)) found.push(child);
    found.push(...all(child, test));
  }
  return found;
}

const DOC = parseHtml(HTML);
const FOOTERS = all(DOC, (e) => e.tag === "footer");

// Split on commas outside parentheses and brackets.
function splitTop(text, separator = ",") {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === separator && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

// Selectors: type, *, #id, .class, [attr], [attr=value], :is, :where, :not,
// :first-child, :last-child, pseudo-elements, and the descendant and child
// combinators. Anything else throws when it would decide the match.
function parseCompound(text) {
  const parts = [];
  let i = 0;
  const name = () => {
    const m = /^-?[_a-zA-Z][\w-]*|^\*/.exec(text.slice(i));
    if (!m) throw new Error(`cannot read selector "${text}"`);
    i += m[0].length;
    return m[0];
  };
  const group = () => {
    let depth = 1;
    const start = i;
    while (depth > 0) {
      if (i >= text.length) throw new Error(`unclosed ( in "${text}"`);
      if (text[i] === "(") depth++;
      else if (text[i] === ")") depth--;
      i++;
    }
    return text.slice(start, i - 1);
  };
  if (/^[a-zA-Z*]/.test(text)) parts.push({ kind: "type", value: name().toLowerCase() });
  while (i < text.length) {
    const ch = text[i];
    if (ch === "#") {
      i++;
      parts.push({ kind: "id", value: name() });
    } else if (ch === ".") {
      i++;
      parts.push({ kind: "class", value: name() });
    } else if (ch === "[") {
      const end = text.indexOf("]", i);
      const m = /^\[\s*([\w-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\s*\]$/.exec(
        text.slice(i, end + 1),
      );
      if (!m) throw new Error(`cannot read attribute selector in "${text}"`);
      parts.push({ kind: "attr", name: m[1].toLowerCase(), value: m[2] ?? m[3] ?? m[4] });
      i = end + 1;
    } else if (text.startsWith("::", i)) {
      i += 2;
      parts.push({ kind: "pseudo-element", value: name() });
      if (text[i] === "(") group();
    } else if (ch === ":") {
      i++;
      const pseudo = name().toLowerCase();
      if (["before", "after", "first-line", "first-letter"].includes(pseudo)) {
        parts.push({ kind: "pseudo-element", value: pseudo });
      } else if (text[i] === "(") {
        i++;
        parts.push({ kind: "pseudo", value: pseudo, args: group() });
      } else parts.push({ kind: "pseudo", value: pseudo });
    } else throw new Error(`cannot read selector "${text}"`);
  }
  return parts;
}

// Compound selectors and combinators, outside parentheses and brackets.
function tokens(text) {
  const out = [];
  let depth = 0;
  let current = "";
  const flush = () => {
    if (current) out.push(current);
    current = "";
  };
  for (const ch of text.trim()) {
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    if (depth === 0 && /\s/.test(ch)) flush();
    else if (depth === 0 && [">", "+", "~"].includes(ch)) {
      flush();
      out.push(ch);
    } else current += ch;
  }
  flush();
  return out;
}

const parsedComplex = new Map();
function parseComplex(text) {
  if (parsedComplex.has(text)) return parsedComplex.get(text);
  const steps = [];
  let combinator = null;
  for (const token of tokens(text)) {
    if (token === ">") combinator = ">";
    else if (token === "+" || token === "~") throw new Error(`sibling combinator in "${text}"`);
    else {
      steps.push({ combinator: combinator ?? " ", parts: parseCompound(token) });
      combinator = null;
    }
  }
  parsedComplex.set(text, steps);
  return steps;
}

function specificity(text) {
  let [a, b, c] = [0, 0, 0];
  for (const { parts } of parseComplex(text))
    for (const part of parts) {
      if (part.kind === "id") a++;
      else if (part.kind === "class" || part.kind === "attr") b++;
      else if (part.kind === "type" && part.value !== "*") c++;
      else if (part.kind === "pseudo-element") c++;
      else if (part.kind === "pseudo" && part.value === "where") continue;
      else if (part.kind === "pseudo" && ["is", "not", "has"].includes(part.value)) {
        const best = splitTop(part.args)
          .map(specificity)
          .sort((x, y) => y[0] - x[0] || y[1] - x[1] || y[2] - x[2])[0];
        a += best[0];
        b += best[1];
        c += best[2];
      } else if (part.kind === "pseudo") b++;
    }
  return [a, b, c];
}

// true, false, or "unknown" for a part this test cannot decide.
function matchPart(element, part) {
  switch (part.kind) {
    case "type":
      return part.value === "*" || element.tag === part.value;
    case "id":
      return element.attrs.id === part.value;
    case "class":
      return element.classes.includes(part.value);
    case "attr":
      return (
        part.name in element.attrs &&
        (part.value === undefined || element.attrs[part.name] === part.value)
      );
    case "pseudo-element":
      return false;
    case "pseudo": {
      const siblings = element.parent?.children ?? [element];
      if (part.value === "is" || part.value === "where") return matchList(element, part.args);
      if (part.value === "not") {
        const inner = matchList(element, part.args);
        return inner === "unknown" ? inner : !inner;
      }
      if (part.value === "root") return element.parent?.tag === "#document";
      if (part.value === "first-child") return siblings[0] === element;
      if (part.value === "last-child") return siblings.at(-1) === element;
      return "unknown";
    }
  }
  return "unknown";
}

function matchCompound(element, parts) {
  let unknown = false;
  for (const part of parts) {
    const result = matchPart(element, part);
    if (result === false) return false;
    if (result === "unknown") unknown = true;
  }
  return unknown ? "unknown" : true;
}

function matchSteps(element, steps, index) {
  const here = matchCompound(element, steps[index].parts);
  if (here === false || index === 0) return here;
  let above = false;
  for (let up = element.parent; up && up.tag !== "#document"; up = up.parent) {
    const result = matchSteps(up, steps, index - 1);
    if (result === true) {
      above = true;
      break;
    }
    if (result === "unknown") above = "unknown";
    if (steps[index].combinator === ">") break;
  }
  if (above === false) return false;
  return here === true && above === true ? true : "unknown";
}

function matchList(element, list) {
  let unknown = false;
  for (const selector of splitTop(list)) {
    const steps = parseComplex(selector);
    const result = matchSteps(element, steps, steps.length - 1);
    if (result === true) return true;
    if (result === "unknown") unknown = true;
  }
  return unknown ? "unknown" : false;
}

// Rules in source order: { selector, declarations, queries } where queries
// lists the media queries the rule sits in (all must match).
function parseCss(source) {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [];
  const walk = (queries, body) => {
    let j = 0;
    while (j < body.length) {
      const open = body.indexOf("{", j);
      if (open < 0) {
        if (body.slice(j).trim())
          throw new Error(`stray text in style.css: ${body.slice(j).trim()}`);
        break;
      }
      const prelude = body.slice(j, open).trim();
      let depth = 1;
      let k = open + 1;
      let quote = null;
      while (depth > 0) {
        if (k >= body.length) throw new Error("unclosed { in style.css");
        const ch = body[k];
        if (quote) {
          if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === "{") depth++;
        else if (ch === "}") depth--;
        k++;
      }
      const inner = body.slice(open + 1, k - 1);
      if (prelude.startsWith("@media")) walk([...queries, prelude.slice(6).trim()], inner);
      else if (/^@(keyframes|-webkit-keyframes|font-face)\b/.test(prelude)) {
        // Neither applies a declaration to an element.
      } else if (prelude.startsWith("@")) throw new Error(`at-rule not handled: ${prelude}`);
      else if (inner.includes("{")) throw new Error(`nested rule not handled in ${prelude}`);
      else rules.push({ selector: prelude, declarations: inner, queries });
      j = k;
    }
  };
  walk([], text);
  return rules;
}

// Media queries: width conditions are numbers; every other feature is a named
// switch that the caller sets. A caller that gives `features.widths` (a Set)
// gets every width a condition names.
const OPS = {
  "<": (a, b) => a < b,
  "<=": (a, b) => a <= b,
  ">": (a, b) => a > b,
  ">=": (a, b) => a >= b,
  "=": (a, b) => a === b,
};
const FLIP = { "<": ">", "<=": ">=", ">": "<", ">=": "<=", "=": "=" };

function px(value) {
  const m = /^(-?\d*\.?\d+)(px)?$/.exec(value.trim());
  if (!m || (!m[2] && Number(m[1]) !== 0)) throw new Error(`width not in px: "${value}"`);
  return Number(m[1]);
}

function condition(text, width, features) {
  const named = (value) => {
    const n = px(value);
    features.widths?.add(n);
    return n;
  };
  const inner = text
    .trim()
    .replace(/^\(|\)$/g, "")
    .trim();
  if (/^not\b|\bor\b|\band\b/.test(inner))
    throw new Error(`nested media condition not handled: ${text}`);
  const colon = /^([\w-]+)\s*:\s*(.+)$/.exec(inner);
  if (colon) {
    const [, name, value] = colon;
    if (name === "min-width") return width >= named(value);
    if (name === "max-width") return width <= named(value);
    if (name === "width") return width === named(value);
    if (/width/.test(name)) throw new Error(`width feature not handled: ${text}`);
    return features(`(${name}: ${value.trim()})`);
  }
  const range = inner.split(/\s*(<=|>=|<|>|=)\s*/);
  if (range.length === 3 || range.length === 5) {
    const names = range.filter((_, i) => i % 2 === 0);
    if (!names.some((n) => /width/.test(n))) return features(`(${inner})`);
    if (range.length === 3 && range[0] === "width") return OPS[range[1]](width, named(range[2]));
    if (range.length === 3 && range[2] === "width")
      return OPS[FLIP[range[1]]](width, named(range[0]));
    if (range.length === 5 && range[2] === "width") {
      const low = OPS[FLIP[range[1]]](width, named(range[0]));
      const high = OPS[range[3]](width, named(range[4]));
      return low && high;
    }
    throw new Error(`width feature not handled: ${text}`);
  }
  if (/^[\w-]+$/.test(inner)) {
    if (/width/.test(inner)) throw new Error(`width feature not handled: ${text}`);
    return features(`(${inner})`);
  }
  throw new Error(`media condition not handled: ${text}`);
}

// Every part is evaluated before the results are combined, so every feature
// a query names reaches `features`.
function mediaQuery(query, width, features) {
  const results = splitTop(query).map((one) => queryPart(one, width, features));
  return results.some(Boolean);
}

function queryPart(one, width, features) {
  let text = one.trim();
  let negate = false;
  const prefix = /^(not|only)\s+/.exec(text);
  if (prefix) {
    negate = prefix[1] === "not";
    text = text.slice(prefix[0].length);
  }
  let typeMatches = true;
  const type = /^([a-z]+)(\s+and\s+|$)/.exec(text);
  if (type && !text.startsWith("(")) {
    if (!["all", "screen", "print"].includes(type[1]))
      throw new Error(`media type not handled: ${one}`);
    typeMatches = type[1] !== "print";
    text = text.slice(type[0].length);
  } else if (negate) throw new Error(`"not" needs a media type: ${one}`);
  const conditions = (text ? text.split(/\s+and\s+/) : []).map((part) => {
    if (!/^\(.*\)$/.test(part.trim())) throw new Error(`media condition not handled: ${one}`);
    return condition(part, width, features);
  });
  const result = typeMatches && conditions.every(Boolean);
  return negate ? !result : result;
}

// The features and the widths the sheet's media queries name.
function scanQueries(rules) {
  const names = new Set();
  const record = (name) => {
    names.add(name);
    return false;
  };
  record.widths = new Set();
  for (const { queries } of rules) for (const query of queries) mediaQuery(query, 0, record);
  return { features: [...names].sort(), widths: [...record.widths].sort((a, b) => a - b) };
}

// Longhands this test reads, from the shorthands that set them.
const INITIAL = {
  display: "inline",
  "flex-direction": "row",
  "flex-wrap": "nowrap",
  "align-content": "normal",
  "overflow-x": "visible",
  "overflow-y": "visible",
  "padding-left": "0",
  "padding-right": "0",
  height: "auto",
  "flex-grow": "0",
  "flex-shrink": "1",
  "flex-basis": "auto",
  width: "auto",
  "min-width": "auto",
  "max-width": "none",
  position: "static",
};

const isNumber = (word) => /^\d*\.?\d+$/.test(word);

function flex(words) {
  const keyword = {
    none: ["0", "0", "auto"],
    auto: ["1", "1", "auto"],
    initial: ["0", "1", "auto"],
  };
  const [grow, shrink, basis] = keyword[words.join(" ")] ?? [
    isNumber(words[0]) ? words[0] : "1",
    isNumber(words[1]) ? words[1] : "1",
    words.find((w, i) => !(isNumber(w) && i < 2)) ?? "0%",
  ];
  return { "flex-grow": grow, "flex-shrink": shrink, "flex-basis": basis };
}

function longhands(property, value) {
  const words = splitTop(value, " ");
  switch (property) {
    case "padding": {
      if (words.length < 1 || words.length > 4) throw new Error(`padding not handled: ${value}`);
      const [, right = words[0], , left = right] = words;
      return { "padding-right": right, "padding-left": left };
    }
    case "padding-inline":
      return { "padding-left": words[0], "padding-right": words[1] ?? words[0] };
    case "padding-inline-start":
      return { "padding-left": value };
    case "padding-inline-end":
      return { "padding-right": value };
    case "overflow":
      return { "overflow-x": words[0], "overflow-y": words[1] ?? words[0] };
    case "flex-flow": {
      const wrap = words.find((w) => ["nowrap", "wrap", "wrap-reverse"].includes(w)) ?? "nowrap";
      const direction = words.find((w) => !["nowrap", "wrap", "wrap-reverse"].includes(w)) ?? "row";
      return { "flex-wrap": wrap, "flex-direction": direction };
    }
    case "place-content":
      return { "align-content": words[0] };
    case "block-size":
      return { height: value };
    case "flex":
      return flex(words);
    case "inline-size":
      return { width: value };
    case "min-inline-size":
      return { "min-width": value };
    case "max-inline-size":
      return { "max-width": value };
    case "all":
    case "overflow-block":
    case "overflow-inline":
      return { [property]: value };
    default:
      return property in INITIAL ? { [property]: value } : {};
  }
}

// A declaration this test cannot resolve carries a problem, raised only if it
// reaches a footer or a hint.
function declarations(text) {
  const out = [];
  for (const piece of splitTop(text, ";")) {
    const colon = piece.indexOf(":");
    if (colon < 0) throw new Error(`cannot read declaration "${piece}"`);
    const property = piece.slice(0, colon).trim().toLowerCase();
    let value = piece.slice(colon + 1).trim();
    const important = /!\s*important$/i.test(value);
    if (important) value = value.replace(/!\s*important$/i, "").trim();
    for (const [name, longhand] of Object.entries(longhands(property, value.toLowerCase()))) {
      let problem = null;
      if (!(name in INITIAL)) problem = `property not handled: ${piece}`;
      else if (/var\(|env\(|attr\(/.test(longhand))
        problem = `computed value not handled: ${piece}`;
      else if (["inherit", "revert", "revert-layer"].includes(longhand))
        problem = `keyword not handled: ${piece}`;
      const resolved = ["initial", "unset"].includes(longhand) ? INITIAL[name] : longhand;
      out.push({ name, value: resolved, important, problem });
    }
  }
  return out;
}

function compile(css) {
  const rules = parseCss(css).map((rule, order) => ({
    ...rule,
    order,
    selectors: splitTop(rule.selector),
    declarations: declarations(rule.declarations),
  }));
  return { rules, ...scanQueries(rules) };
}

// Which declarations reach an element does not depend on the width; only
// which media blocks apply does.
function candidates(sheet, element) {
  sheet.cache ??= new Map();
  if (sheet.cache.has(element)) return sheet.cache.get(element);
  const found = [];
  // A rule that sets nothing this test reads cannot change the result.
  for (const rule of sheet.rules)
    for (const selector of rule.declarations.length ? rule.selectors : []) {
      const steps = parseComplex(selector);
      const match = matchSteps(element, steps, steps.length - 1);
      if (match === "unknown")
        throw new Error(`cannot decide whether "${selector}" matches ${element.tag}`);
      if (!match) continue;
      const weight = specificity(selector);
      for (const { name, value, important, problem } of rule.declarations) {
        if (problem) throw new Error(problem);
        found.push({
          name,
          value,
          queries: rule.queries,
          key: [important ? 1 : 0, ...weight, rule.order],
        });
      }
    }
  sheet.cache.set(element, found);
  return found;
}

function applies(sheet, query, width, features) {
  sheet.media ??= new Map();
  const key = `${query}|${width}|${features.key}`;
  if (!sheet.media.has(key)) sheet.media.set(key, mediaQuery(query, width, features));
  return sheet.media.get(key);
}

function computed(sheet, element, width, features) {
  const values = { ...INITIAL, display: element.tag === "span" ? "inline" : "block" };
  for (const [name, { value }] of Object.entries(winners(sheet, element, width, features)))
    values[name] = value;
  return values;
}

function winners(sheet, element, width, features) {
  const winners = {};
  for (const candidate of candidates(sheet, element)) {
    if (!candidate.queries.every((q) => applies(sheet, q, width, features))) continue;
    const best = winners[candidate.name];
    if (!best || compareKeys(candidate.key, best.key) > 0) winners[candidate.name] = candidate;
  }
  return winners;
}

function compareKeys(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

function combinations(names) {
  const out = [];
  for (let mask = 0; mask < 2 ** names.length; mask++) {
    const on = new Set(names.filter((_, i) => mask & (2 ** i)));
    const features = (name) => on.has(name);
    features.key = mask;
    out.push(features);
  }
  return out;
}

const zero = (value) => /^0(\.0+)?([a-z%]+)?$/.test(value);

// Every way the footers and their hints resolve at one width.
function layouts(sheet, width) {
  const out = [];
  for (const features of combinations(sheet.features))
    for (const footer of FOOTERS) {
      const spans = footer.children.filter((e) => e.tag === "span");
      out.push({
        id: footer.attrs.id,
        footer: computed(sheet, footer, width, features),
        spans: spans.map((span) => computed(sheet, span, width, features)),
      });
    }
  return out;
}

const clips = (v) =>
  v["flex-wrap"] === "wrap" &&
  v["flex-direction"] === "row" &&
  ["flex-start", "start"].includes(v["align-content"]) &&
  ["hidden", "clip"].includes(v["overflow-x"]) &&
  ["hidden", "clip"].includes(v["overflow-y"]) &&
  zero(v["padding-left"]) &&
  zero(v["padding-right"]);

const twoRows = (v) =>
  v["flex-wrap"] === "wrap" &&
  v["flex-direction"] === "row" &&
  v["align-content"] === "center" &&
  v["overflow-x"] === "visible" &&
  v["overflow-y"] === "visible" &&
  v["padding-left"] === "6px" &&
  v["padding-right"] === "6px";

const shown = (v) => ["flex", "none"].includes(v.display);

// A zero minimum is the same as auto here: the footer clips, so its automatic
// minimum width is zero.
const sizedAsToday = (v) =>
  v["flex-grow"] === "1" &&
  v["flex-shrink"] === "1" &&
  zero(v["flex-basis"]) &&
  v.width === "auto" &&
  (v["min-width"] === "auto" || zero(v["min-width"])) &&
  v["max-width"] === "none" &&
  v.position === "static";

// The largest width at which a footer keeps its two centred rows in every
// combination of the other media features, or null.
function wrapWidth(sheet, footer) {
  let found = null;
  for (let width = 200; width <= 2000; width++)
    if (combinations(sheet.features).every((f) => twoRows(computed(sheet, footer, width, f))))
      found = width;
  return found;
}

const ABOVE = [1, 60, 80, 81, 160, 220, 221, 360, 440, 441, 860];

// The fixed samples plus each width the sheet's queries name, one below and
// one above, so a new breakpoint brings its own samples.
function sampleWidths(sheet, wrap) {
  const named = sheet.widths.flatMap((w) => [w - 1, w, w + 1]);
  const unique = (list) => [...new Set(list)].sort((a, b) => a - b);
  return {
    above: unique([...ABOVE.map((d) => wrap + d), ...named.filter((w) => w > wrap)]),
    atOrBelow: unique([wrap, wrap - 40, ...named.filter((w) => w <= wrap && w >= 200)]),
  };
}

// What is wrong with a stylesheet, as a list of messages; empty when it fits.
function problems(css) {
  const sheet = compile(css);
  const found = [];
  const widths = FOOTERS.map((footer) => wrapWidth(sheet, footer));
  FOOTERS.forEach((footer, i) => {
    if (widths[i] === null) found.push(`#${footer.attrs.id}: no width keeps the two-row footer`);
  });
  if (found.length) return found;
  const wrap = widths[0];
  if (widths.some((w) => w !== wrap)) return [`the footers wrap at ${widths.join(" and ")}px`];
  const { above, atOrBelow } = sampleWidths(sheet, wrap);
  const check = (width, ok, what) => {
    for (const { id, footer, spans } of layouts(sheet, width)) {
      if (!shown(footer)) found.push(`#${id} at ${width}px: display ${footer.display}`);
      const bad = ok(footer, spans);
      if (bad) found.push(`#${id} at ${width}px: ${what}: ${bad}`);
    }
  };
  const describe = (v, keys) => keys.map((k) => `${k} ${v[k]}`).join(", ");
  const clipKeys = [
    "flex-wrap",
    "flex-direction",
    "align-content",
    "overflow-x",
    "overflow-y",
    "padding-left",
    "padding-right",
  ];
  for (const width of above)
    check(
      width,
      (footer, spans) => {
        if (!clips(footer)) return describe(footer, clipKeys);
        const tall = spans.filter((s) => s.height !== "100%");
        return tall.length ? `hint height ${tall[0].height}` : "";
      },
      "does not clip",
    );
  const sizeKeys = ["flex-grow", "flex-shrink", "flex-basis", "width", "min-width", "max-width"];
  for (const width of above)
    check(
      width,
      (footer) => (sizedAsToday(footer) ? "" : describe(footer, [...sizeKeys, "position"])),
      "is sized differently",
    );
  for (const width of atOrBelow)
    check(
      width,
      (footer, spans) => {
        if (!twoRows(footer)) return describe(footer, clipKeys);
        const changed = spans.filter((s) => s.height !== "auto");
        return changed.length ? `hint height ${changed[0].height}` : "";
      },
      "two-row wrap changed",
    );
  // A zoomed browser can report a width between two whole pixels: there the
  // footer must still either wrap onto two rows or clip, so the clip query
  // must be the exact complement of the wrap query.
  const between = [];
  for (let step = -16; step <= 32; step++) between.push(wrap + step / 16);
  for (const width of between)
    for (const { id, footer } of layouts(sheet, width))
      if (!twoRows(footer) && !clips(footer))
        found.push(`#${id} at ${width}px: neither wraps nor clips`);
  for (const footer of FOOTERS) {
    const always = (f) => f;
    always.key = "none";
    const wrapQuery = winners(sheet, footer, wrap, always)["align-content"]?.queries ?? [];
    const clipQuery = winners(sheet, footer, wrap + 1, always)["overflow-y"]?.queries ?? [];
    for (const width of [...between, ...above, ...atOrBelow])
      for (const features of combinations(sheet.features)) {
        const wraps = wrapQuery.every((q) => applies(sheet, q, width, features));
        const clipsHere = clipQuery.every((q) => applies(sheet, q, width, features));
        if (wraps === clipsHere)
          found.push(
            `#${footer.attrs.id} at ${width}px: the clip query is not the complement of the wrap query`,
          );
      }
  }
  return [...new Set(found)];
}

const css = STYLE;

test("the footers are the ones in index.html", () => {
  assert.deepEqual(
    FOOTERS.map((f) => f.attrs.id),
    ["foot", "flight"],
  );
  for (const footer of FOOTERS) assert.ok(footer.children.some((e) => e.tag === "span"));
});

test("above the wrap width the footer clips a hint that does not fit", () => {
  assert.deepEqual(problems(css), []);
});

// Stylesheets made from style.css, each with what the checks must say.
function replace(source, from, to) {
  assert.ok(source.includes(from), `style.css no longer has: ${from}`);
  return source.replace(from, to);
}
const clipQuery = /@media ([^{]+)\{(\s*footer \{ flex-wrap: wrap; align-content: flex-start;)/;
const clipBlock =
  /@media [^{]+\{\s*footer \{ flex-wrap: wrap; align-content: flex-start;[^}]*\}\s*footer > span \{[^}]*\}\s*\}/;
function withClipQuery(query) {
  assert.match(css, clipQuery);
  return css.replace(clipQuery, `@media ${query} {$2`);
}
const CLIP_RULE =
  "  footer { flex-wrap: wrap; align-content: flex-start; overflow: hidden; padding: 0; }";
const SPAN_RULE = "  footer > span { height: 100%; }";
const AT_960 = "  footer { font-size: 12px; gap: 7px; }";
const AT_820 = "  footer { font-size: 11px; gap: 5px; }";
const WRAP = "  footer { flex-wrap: wrap; align-content: center; gap: 3px 9px; }";
const BASE_PADDING = "  padding: 0 6px;\n  pointer-events: none;";
const inMedia = (query, declaration) =>
  `${css}\n@media ${query} {\n  footer { ${declaration}; }\n}\n`;

const MUTANTS = [
  // A later or extra rule that undoes the clip.
  [
    "a later nowrap at 820px",
    () => replace(css, AT_820, AT_820.replace(" }", " flex-wrap: nowrap; }")),
    "flex-wrap nowrap",
  ],
  [
    "a later side padding at 960px",
    () => replace(css, AT_960, AT_960.replace(" }", " padding: 0 6px; }")),
    "padding-left 6px",
  ],
  [
    "a later overflow: visible at 960px",
    () => replace(css, AT_960, AT_960.replace(" }", " overflow: visible; }")),
    "overflow-x visible",
  ],
  [
    "an extra hint height: auto",
    () => replace(css, SPAN_RULE, `${SPAN_RULE}\n  footer > span { height: auto; }`),
    "hint height auto",
  ],
  // Other ways to write the same layout.
  ["overflow: clip", () => replace(css, CLIP_RULE, CLIP_RULE.replace("hidden", "clip")), null],
  ["range syntax", () => withClipQuery("(width > 740px)"), null],
  [
    "padding: 0px",
    () => replace(css, CLIP_RULE, CLIP_RULE.replace("padding: 0;", "padding: 0px;")),
    null,
  ],
  [
    "footer span for the hint",
    () => replace(css, SPAN_RULE, "  footer span { height: 100%; }"),
    null,
  ],
  [
    "#foot, #flight for the footer",
    () => replace(css, CLIP_RULE, CLIP_RULE.replace("footer {", "#foot, #flight {")),
    null,
  ],
  // Clipping or wrapping only #foot leaves #flight out.
  [
    "#foot alone for the clip rule",
    () => replace(css, CLIP_RULE, CLIP_RULE.replace("footer {", "#foot {")),
    "#flight at 741px: does not clip",
  ],
  [
    "#foot alone for the wrap rule",
    () => replace(css, WRAP, WRAP.replace("footer {", "#foot {")),
    "#flight: no width keeps the two-row footer",
  ],
  // A gap of one pixel between the two queries.
  [
    "a clip query one pixel above the wrap query",
    () => withClipQuery("(min-width: 741px)"),
    "740.5px: neither wraps nor clips",
  ],
  // More breakage of each kind.
  [
    "clip only below a height",
    () => withClipQuery("(min-width: 741px) and (max-height: 760px)"),
    "overflow-x visible",
  ],
  [
    "a later, more specific rule",
    () => `${css}\n#taskbar > footer { overflow: visible; }\n`,
    "overflow-x visible",
  ],
  [
    "an earlier, more specific rule",
    () => replace(css, "footer b {", "#taskbar footer { padding: 0 6px; }\nfooter b {"),
    "padding-left 6px",
  ],
  [
    "!important side padding",
    () => replace(css, BASE_PADDING, BASE_PADDING.replace("0 6px;", "0 6px !important;")),
    "padding-left 6px",
  ],
  [
    "the wrap width moved, not the clip width",
    () => replace(css, "@media (max-width: 740px)", "@media (max-width: 700px)"),
    "#foot at 701px: does not clip",
  ],
  ["the clip block deleted", () => css.replace(clipBlock, ""), "overflow-x visible"],
  ["the hint height rule deleted", () => replace(css, SPAN_RULE, ""), "hint height auto"],
  [
    "a later flex-flow shorthand",
    () => replace(css, AT_960, AT_960.replace(" }", " flex-flow: row nowrap; }")),
    "flex-wrap nowrap",
  ],
  [
    "a later padding-inline",
    () => replace(css, AT_820, AT_820.replace(" }", " padding-inline: 6px; }")),
    "padding-left 6px",
  ],
  [
    "a later overflow-y",
    () => replace(css, AT_820, AT_820.replace(" }", " overflow-y: visible; }")),
    "overflow-y visible",
  ],
  [
    "the clip reaching the two-row widths",
    () => withClipQuery("(min-width: 700px)"),
    "#foot at 700px: does not clip",
  ],
  [
    "a column footer",
    () => replace(css, CLIP_RULE, CLIP_RULE.replace(" }", " flex-direction: column; }")),
    "flex-direction column",
  ],
  // A feature after a width condition, or after a comma part, is still tried
  // both ways.
  [
    "nowrap on a tall screen",
    () => inMedia("(min-width: 741px) and (min-height: 1000px)", "flex-wrap: nowrap"),
    "flex-wrap nowrap",
  ],
  [
    "side padding on a tall screen, after a comma",
    () => inMedia("(max-width: 100px), (min-height: 1000px)", "padding: 0 6px"),
    "padding-left 6px",
  ],
  [
    "overflow: visible on a tall screen",
    () => inMedia("(min-width: 741px) and (min-height: 1000px)", "overflow: visible"),
    "does not clip: flex-wrap wrap, flex-direction row, align-content flex-start, overflow-x visible",
  ],
  [
    "overflow: visible on a tall screen, after a comma",
    () => inMedia("(max-width: 100px), (min-height: 1000px)", "overflow: visible"),
    "does not clip: flex-wrap wrap, flex-direction row, align-content flex-start, overflow-x visible",
  ],
  // A breakpoint of its own between two of the fixed sample widths.
  [
    "side padding between two sample widths",
    () => inMedia("(min-width: 1001px) and (max-width: 1050px)", "padding: 0 6px"),
    "padding-left 6px",
  ],
  // The footer's own size and place in the taskbar.
  [
    "a footer that cannot shrink below its hints",
    () => replace(css, AT_960, AT_960.replace(" }", " min-width: max-content; }")),
    "min-width max-content",
  ],
  [
    "a footer that neither grows nor shrinks",
    () => replace(css, AT_960, AT_960.replace(" }", " flex: none; }")),
    "flex-grow 0",
  ],
  [
    "a footer taken out of the row",
    () => replace(css, CLIP_RULE, CLIP_RULE.replace(" }", " position: absolute; }")),
    "position absolute",
  ],
  // Each query form and sample the check reads.
  [
    "nowrap where a height is not reached",
    () =>
      `${css}\n@media (min-width: 741px) {\n  @media not all and (min-height: 1000px) {\n    footer { flex-wrap: nowrap; }\n  }\n}\n`,
    "flex-wrap nowrap",
  ],
  [
    "nowrap in a media block inside another",
    () =>
      `${css}\n@media (min-width: 741px) {\n  @media (min-height: 1000px) {\n    footer { flex-wrap: nowrap; }\n  }\n}\n`,
    "flex-wrap nowrap",
  ],
  [
    "side padding between two sample widths, range syntax",
    () => inMedia("(1001px <= width <= 1050px)", "padding: 0 6px"),
    "padding-left 6px",
  ],
  [
    "no side padding in a narrow band below the wrap width",
    () => inMedia("(min-width: 600px) and (max-width: 610px)", "padding: 0"),
    "#foot at 600px: two-row wrap changed",
  ],
  [
    "a footer that cannot shrink",
    () => replace(css, AT_960, AT_960.replace(" }", " flex: 1 0 auto; }")),
    "flex-shrink 0",
  ],
  [
    "flex written out in full",
    () => replace(css, AT_960, AT_960.replace(" }", " flex: 1 1 0px; }")),
    null,
  ],
  [
    "a zero minimum width",
    () => replace(css, AT_960, AT_960.replace(" }", " min-width: 0; }")),
    null,
  ],
];

for (const [name, make, expected] of MUTANTS)
  test(`fit check ${expected ? "rejects" : "accepts"}: ${name}`, () => {
    const found = problems(make());
    if (expected === null) assert.deepEqual(found, []);
    else
      assert.ok(
        found.some((p) => p.includes(expected)),
        `wanted "${expected}", got ${JSON.stringify(found.slice(0, 3))}`,
      );
  });

test("a selector or query the check cannot decide fails loudly", () => {
  assert.throws(() => problems(`${css}\nfooter:hover { overflow: visible; }\n`), /cannot decide/);
  assert.throws(
    () => problems(`${css}\n@supports (display: grid) { footer { padding: 0; } }\n`),
    /at-rule not handled/,
  );
  assert.throws(
    () => problems(`${css}\n@media (min-width: 50em) { footer { padding: 0; } }\n`),
    /not in px/,
  );
  assert.throws(
    () => problems(`${css}\n@media (not (min-height: 1000px)) { footer { padding: 0; } }\n`),
    /nested media condition/,
  );
  assert.throws(
    () =>
      problems(
        `${css}\n@media (min-width: 741px) { @supports (gap: 1px) { footer { padding: 0; } } }\n`,
      ),
    /at-rule not handled/,
  );
  assert.throws(() => problems(`${css}\nfooter { padding: var(--pad); }\n`), /computed value/);
});
