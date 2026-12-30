"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");
const { triage, visibleSources } = require("../src/triage");
const { read, append } = require("../src/policy");
const { record, load, settings } = require("../src/policy-store");

const proposal = {
  type: "propose",
  actor: "ari",
  expected: 0,
  amount: 80,
  effective: "2026-07-01",
  supersedes: ["D02", "G02"],
};
const review = { type: "approve", actor: "dana", expected: 1, confirmed: true };
const revoke = { type: "revoke", actor: "dana", expected: 2, reason: "budget" };
const pending = append([], proposal);
const approved = append(pending, review);
const revoked = append(approved, revoke);
const q = "What is the monthly commuter pass allowance?";
const decision = (events, asOf = "2026-07-01") => triage(q, "employee", { events, asOf });

test("all four reproduced out-of-scope answers now require review", () => {
  for (const question of [
    "Can I get a payout for unused sick leave?",
    "How much does it cost to enroll in health insurance?",
    "How do I register my dog for health benefits?",
    "Can a contractor carry over unused vacation days?",
  ]) {
    const r = triage(question);
    assert.equal(r.draft, null, question);
    assert.deepEqual(r.citations, []);
    assert.deepEqual(r.evidence, []);
  }
});

test("a current amount never authorizes an expense, eligibility, or exception decision", () => {
  for (const question of [
    "Can I expense my transit pass?",
    "Can I claim a home office chair?",
    "Do I qualify for a home office internet allowance?",
    "How do I submit payroll corrections?",
    "Can I roll over overtime hours?",
    "What if I missed the new hire enrollment deadline for benefits?",
  ]) {
    const result = triage(question, "people", { events: approved, asOf: "2026-07-01" });
    assert.equal(result.draft, null, question);
    assert.deepEqual(result.citations, []);
  }
});

test("replacement needs both current source IDs, a curated figure and a valid window", () => {
  for (const invalid of [
    { supersedes: ["G02"] },
    { supersedes: ["G02", "G02"] },
    { supersedes: ["D02", "G02", "D03"] },
    { amount: 75 },
    { amount: "80" },
    { actor: "dana" },
    { actor: "admin" },
    { effective: "2026-06-31" },
    { text: "unreviewed" },
    { expected: 1 },
  ])
    assert.throws(() => append([], { ...proposal, ...invalid }));
  assert.throws(() => append(pending, { ...proposal, expected: 1 }), /already/);
  assert.throws(() => read([], "2027-01-01"), /snapshot/);
});

test("the same dual-role actor cannot approve, reject or revoke their own policy", () => {
  const proposed = append([], { ...proposal, actor: "casey" });
  assert.throws(() => append(proposed, { ...review, actor: "casey" }), /other than/);
  assert.throws(
    () => append(proposed, { type: "reject", actor: "casey", expected: 1, reason: "budget" }),
    /other than/,
  );
  assert.throws(() => append(append(proposed, review), { ...revoke, actor: "casey" }), /other than/);
  assert.throws(() => append(proposed, { ...review, confirmed: false }), /Confirm/);
  assert.throws(() => append(approved, review), /Stale/);
});

test("pending and scheduled changes are invisible to retrieval until effective", () => {
  for (const r of [decision(pending), decision(approved, "2026-06-15"), decision([], "2026-10-01")]) {
    assert.equal(r.reason, "conflict");
    assert.equal(r.draft, null);
    assert.doesNotMatch(JSON.stringify(r), /P01|\bari\b|\bdana\b|supersedes/);
  }
  const current = decision(approved);
  assert.equal(current.asOf, "2026-07-01");
  assert.deepEqual(current.citations, ["P01"]);
  assert.deepEqual(
    current.evidence.map((s) => s.id),
    ["P01"],
  );
  assert.match(current.draft, /\$80/);
  assert.doesNotMatch(JSON.stringify(current), /D02|G02|\bari\b|\bdana\b|\$60/);
});

test("expiry, revocation and pending replacements never revive a superseded figure", () => {
  const replacement = append(revoked, { ...proposal, expected: 3, amount: 60 });
  const rejected = append(replacement, { type: "reject", actor: "dana", expected: 4, reason: "evidence" });
  for (const r of [
    decision(approved, "2026-10-01"),
    decision(revoked),
    decision(replacement),
    decision(rejected),
  ]) {
    assert.ok(["expired", "revoked"].includes(r.reason));
    assert.deepEqual(r.evidence, []);
    assert.equal(r.draft, null);
  }
  const accepted = append(replacement, { ...review, expected: 4 });
  assert.deepEqual(decision(accepted).citations, ["P04"]);
  assert.match(decision(accepted).draft, /\$60/);
  assert.equal(read(accepted).history.length, 5);
});

test("date changes recalculate unrelated policies and preserve audience boundaries", () => {
  const context = { events: approved, asOf: "2026-07-01" };
  const home = "How much is the home office allowance?";
  assert.equal(triage(home).reason, "expired");
  assert.deepEqual(triage(home, "employee", context).citations, ["D05"]);
  assert.ok(!visibleSources("employee", context).some((s) => s.access === "people"));
  const question = "Who signs off late payroll corrections?";
  assert.deepEqual(triage(question, "people", context).citations, ["D03"]);
  assert.deepEqual(triage(question, "employee", context).evidence, []);
  assert.throws(() => triage(question, "admin", context));
});

test("stored commands are replayed under validation and stale writers cannot replace an approval", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "briefbase-rules-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const db = join(dir, "policy.sqlite");
  assert.throws(() => load(db));
  assert.equal(record(db, proposal).revision, 1);
  const reader = settings(["--policy-db", db, "--as-of", "2026-07-01"]);
  assert.equal(triage(q, reader.audience, reader.snapshot()).reason, "conflict");
  record(db, review);
  assert.throws(() => record(db, review), /Stale/);
  assert.equal(load(db).length, 2);
  assert.equal(triage(q, reader.audience, reader.snapshot()).status, "draft");
  record(db, revoke);
  assert.equal(triage(q, reader.audience, reader.snapshot()).reason, "revoked");
  const changed = load(db);
  changed[0].command.amount = 600;
  assert.throws(() => read(changed), /documented/);
  assert.throws(() => settings(["--as-of", "invalid"]));
});

test("operator CLI and read-only batch use the same policy state", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "briefbase-cli-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const db = join(dir, "policy.sqlite");
  const run = (file, args, input) =>
    spawnSync(process.execPath, [join(__dirname, "../src", file), ...args], {
      encoding: "utf8",
      input: JSON.stringify(input),
    });
  for (const command of [proposal, review]) assert.equal(run("manage.js", [db], command).status, 0);
  assert.equal(JSON.parse(run("manage.js", [db, "--show"]).stdout).revision, 2);
  const query = { id: "HR-9", question: q };
  const args = ["--policy-db", db, "--as-of", "2026-07-01"];
  assert.deepEqual(JSON.parse(run("inbox.js", args, query).stdout).citations, ["P01"]);
  assert.equal(run("inbox.js", args, { ...query, audience: "people" }).status, 1);
  assert.equal(run("inbox.js", ["--policy-db", join(dir, "missing.sqlite")], query).status, 1);
  const blocked = run("manage.js", [db], { ...revoke, reason: "untrusted details" });
  assert.equal(blocked.status, 1);
  assert.doesNotMatch(blocked.stderr, /untrusted details/);
});
