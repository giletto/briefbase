"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { preview, nextEvent } = require("../src/impact");
const { triage, impact } = require("../src/triage");
const sync = require("../src/sync");
const inbox = [
  "When do new hires enroll in benefits?",
  "How many vacation days roll over?",
  "Who approves a payroll correction?",
  "What is the monthly commuter allowance?",
  "Where is the portal?",
].map((question, i) => ({ question, id: "test-" + i }));
const context = { asOf: "2026-06-15", sourceEvents: [], events: [] };

test("a proposed restriction accounts for the handbook and its three derivatives without disclosing them", () => {
  const result = preview(inbox, "employee", context, "D01");
  assert.deepEqual(
    result.providers.map((p) => p.before - p.after),
    [1, 1, 1, 1],
  );
  assert.deepEqual([result.prior, result.ready, result.counts.held], [2, 1, 1]);
  assert.doesNotMatch(
    JSON.stringify(result),
    /test-|eligibility|21 calendar|benefits|payroll|new hires|employee_id/,
  );
  const privileged = preview(inbox, "people", context, "D01");
  assert.equal(privileged.counts.unchanged, inbox.length);
  assert.equal(privileged.ready, 3);
  assert.ok(privileged.providers.every((p) => p.before === p.after));
  assert.deepEqual(context.sourceEvents, []);
});

test("all proposed source transitions match the actual queue under the same date and audience", () => {
  for (const asOf of ["2026-06-15", "2026-07-01", "2026-10-01"]) {
    for (const audience of ["employee", "people"]) {
      for (let mask = 0; mask < 8; mask++) {
        const targets = Object.keys(sync.controls);
        const current = { ...context, asOf, sourceEvents: [] };
        targets.forEach((key, i) => {
          if ((mask >> i) & 1)
            current.sourceEvents = sync.append(current.sourceEvents, nextEvent(current.sourceEvents, key));
        });
        const original = structuredClone(current);
        for (const key of targets) {
          const { prior, ready, command, rows, counts } = preview(inbox, audience, current, key);
          assert.deepEqual(current, original);
          const after = { ...current, sourceEvents: sync.append(current.sourceEvents, command) };
          const applied = impact(inbox, audience, after);
          assert.deepEqual(rows, applied.rows);
          assert.deepEqual(counts, applied.counts);
          const drafts = (scope) =>
            inbox.filter((item) => triage(item.question, audience, scope).draft).length;
          assert.equal(prior, drafts(current));
          assert.equal(ready, drafts(after));
        }
      }
    }
  }
});

test("unsupported audiences and stale event histories fail before preview", () => {
  assert.throws(() => preview(inbox, "owner", context, "D01"), /audience/);
  assert.throws(() => preview(inbox, "employee", context, "constructor"), /control/);
  assert.throws(
    () =>
      preview(
        inbox,
        "employee",
        { ...context, sourceEvents: [{ seq: 2, target: "D06", change: "restrict" }] },
        "Drive",
      ),
    /incomplete/,
  );
});
