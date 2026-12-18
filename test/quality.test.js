import assert from "node:assert/strict";
import test from "node:test";
import { blocks } from "../scripts/complexity.js";
import { approved, changes, summary, totals, validate } from "../scripts/quality.js";

const key = "cognitive src/demo.js.tick";
const row = { key, metric: "cognitive", score: 50 };
const entry = {
  key,
  max: 50,
  reason: "Contacts resolve in tick order",
  protectedBy: "test/quality.test.js",
  reviewAfter: "2030-06-01",
};
const today = "2030-01-01";

test("exceptions allow only the requested score and ratchet after a merge", () => {
  const requested = validate([entry], [row], changes([], [entry]), today);
  assert.equal(blocks("cognitive", 50, 45, requested.get(key)), false);
  assert.equal(blocks("cognitive", 51, 45, requested.get(key)), true);
  const unchanged = changes([entry], [{ ...entry }]);
  const old = validate([entry], [{ ...row, score: 43 }], unchanged, today);
  assert.equal(blocks("cognitive", 43, 42, old.get(key)), true);
  assert.equal(changes([entry], [{ ...entry, reason: "Different reason" }]).length, 1);
  assert.deepEqual(changes([entry], []), []);
});

test("reject stale, duplicate, untested and unbounded exceptions", () => {
  for (const patch of [
    { key: "*" },
    { max: 49 },
    { max: 51 },
    { reason: " " },
    { protectedBy: "test/missing.test.js" },
    { protectedBy: "../test/quality.test.js" },
    { reviewAfter: today },
    { reviewAfter: "2030-02-31" },
  ]) {
    const entries = [{ ...entry, ...patch }];
    assert.throws(() => validate(entries, [row], entries, today), /complexity-exceptions/);
  }
  assert.throws(() => validate([entry, entry], [row], [], today), /Duplicate/);
  assert.throws(() => validate([entry], [{ ...row, score: 40 }], [], today), /obsolete/);
});

test("only a current independent human approval counts", () => {
  const review = {
    state: "APPROVED",
    author_association: "COLLABORATOR",
    user: { login: "peer", type: "User" },
    commit_id: "head",
  };
  const check = (...reviews) => approved(reviews, "writer", "head");
  assert.equal(check(review), true);
  for (const patch of [
    { commit_id: "old" },
    { user: { login: "writer", type: "User" } },
    { user: { login: "bot", type: "Bot" } },
    { author_association: "NONE" },
  ]) {
    assert.equal(check({ ...review, ...patch }), false);
  }
  assert.equal(check(review, { ...review, state: "DISMISSED" }), false);
  assert.equal(check(review, { ...review, state: "CHANGES_REQUESTED" }), false);
  assert.equal(check(review, { ...review, state: "COMMENTED" }), true);
});

test("summary counts unique functions at their highest severity and shows deltas", () => {
  const policy = { entries: [], modules: 3 };
  const moderate = { key: "cyclomatic src/demo.js.tick", metric: "cyclomatic", score: 21 };
  const report = summary(
    totals([moderate], policy),
    totals([moderate, row], { entries: [entry], modules: 4 }),
    1,
  );
  assert.ok(report.includes("| High-complexity functions | 0 | 1 | +1 |"));
  assert.ok(report.includes("| Moderate-complexity functions | 1 | 0 | -1 |"));
  assert.ok(report.includes("| Explicit checkJs modules | 3 | 4 | +1 |"));
  assert.ok(report.includes("| Registered exceptions | 0 | 1 | +1 |"));
});
