"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, rmSync, copyFileSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { DatabaseSync } = require("node:sqlite");
const { spawnSync } = require("node:child_process");
const { visibleSources, triage } = require("../src/triage");
const { append, scope, compare } = require("../src/sync");
const { apply, load } = require("../src/sync-store");
const { settings } = require("../src/policy-store");
const restrict = { seq: 1, target: "D01", change: "restrict" };
const resume = { seq: 2, target: "D01", change: "restore" };
const q = "How many days to enroll in benefits?";
const p = "Who signs off on a late payroll adjustment?";
const file = (t) => {
  const dir = mkdtempSync(join(tmpdir(), "feed-"));
  t.after(() => rmSync(dir, { recursive: true }));
  return join(dir, "sources.sqlite");
};

test("restricted topics disappear from employee evidence, including derivative summaries", () => {
  const context = { sourceEvents: [restrict] };
  const result = triage(q, "employee", context);
  assert.equal(result.reason, "unavailable");
  assert.doesNotMatch(JSON.stringify(result), /D01|G01|S01|N01|21 calendar|30 days/);
  assert.ok(!visibleSources("employee", context).some((s) => s.topic === "enroll"));
  const internal = triage(q, "people", context);
  assert.deepEqual(internal.citations, ["D01"]);
  assert.ok(internal.evidence.every((e) => e.access === "people"));
  assert.equal(triage("Do I carry over unused PTO?", "employee", context).reason, "supported");
});

test("restoring a source never lifts baseline audience restrictions", () => {
  const context = { sourceEvents: [restrict, resume] };
  assert.equal(triage(q, "employee", context).citations[0], "D01");
  assert.deepEqual(triage(p, "employee", context).evidence, []);
  assert.equal(triage(p, "people", context).citations[0], "D03");
});

test("an interrupted Drive sync suppresses drafts across topics including an approved replacement", () => {
  const { append: decide } = require("../src/policy");
  const events = decide(
    decide([], {
      type: "propose",
      actor: "ari",
      expected: 0,
      amount: 80,
      effective: "2026-07-01",
      supersedes: ["D02", "G02"],
    }),
    { type: "approve", actor: "dana", expected: 1, confirmed: true },
  );
  const context = {
    sourceEvents: [restrict, { seq: 2, target: "Drive", change: "pause" }],
    events,
    asOf: "2026-07-01",
  };
  for (const question of [
    q,
    p,
    "Monthly commuter allowance?",
    "Unused PTO rollover?",
    "What is the home office budget?",
  ]) {
    const result = triage(question, "people", context);
    assert.equal(result.reason, "offline");
    assert.equal(result.draft, null);
    assert.deepEqual(result.evidence, []);
    assert.deepEqual(result.citations, []);
  }
  assert.equal(triage("Moving expenses?", "employee", context).reason, "unverified");
  context.sourceEvents.push({ seq: 3, target: "Drive", change: "resume" });
  assert.equal(triage(q, "employee", context).reason, "unavailable");
  assert.deepEqual(triage("Monthly commuter allowance?", "employee", context).citations, ["P01"]);
});

test("idempotent retries are safe and malformed or out-of-order changes fail closed", () => {
  const initial = append([], restrict);
  const restored = append(initial, resume);
  assert.equal(append(restored, restrict), restored);
  for (const command of [
    null,
    {},
    { seq: 1, target: "D06", change: "restrict" },
    { ...resume, seq: 3 },
    { ...resume, secret: "x" },
    { ...resume, target: "constructor" },
    { ...resume, target: "D03" },
    { ...resume, seq: 2.1 },
    { ...resume, change: "restrict" },
    { ...resume, change: "resume" },
    { ...resume, change: "allow" },
  ]) {
    assert.throws(() => append(initial, command));
  }
  for (const sourceEvents of [null, {}, [resume], [restrict, restrict], new Array(2)]) {
    assert.throws(() => triage(q, "employee", { sourceEvents }));
  }
  assert.throws(() => scope([], "root"));
  assert.equal(append(initial, resume).length, 2);
});

test("impact compares the same queue, omits source and requester text, and recalculates both scopes", () => {
  const entries = [q, p, "Unused vacation days rollover?"];
  const request = (audience, sourceEvents) =>
    entries.map((question, i) => ({
      id: "private-" + i,
      result: triage(question, audience, { sourceEvents }),
    }));
  const before = request("employee", []),
    after = request("employee", [restrict]);
  const r = compare(before, after);
  assert.deepEqual(r.counts, { checked: 3, held: 1, restored: 0, changed: 0, unchanged: 2 });
  assert.doesNotMatch(JSON.stringify(r), /private|handbook|21 calendar|enroll|D01|payroll/);
  assert.equal(compare(after, before).counts.restored, 1);
  assert.equal(compare(request("people", []), request("people", [restrict])).counts.unchanged, 3);
  assert.throws(() => compare(before, request("people", [])));
  assert.throws(() => compare(before, after.slice(1)));
  assert.throws(() => compare(before, after.reverse()));
});

test("SQLite feed detects gaps, collisions, replay after restoration and loss of stored events", (t) => {
  const db = file(t);
  assert.throws(() => load(db));
  assert.equal(apply(db, restrict).replayed, false);
  assert.throws(() => apply(db, { ...resume, seq: 3 }));
  assert.throws(() => apply(db, { ...restrict, target: "D06" }));
  assert.equal(apply(db, resume).flags.D01, false);
  assert.equal(apply(db, restrict).replayed, true);
  assert.equal(load(db).length, 2);
  const writer = new DatabaseSync(db);
  writer.exec("DELETE FROM source_events WHERE seq=2");
  writer.close();
  assert.throws(() => load(db), /incomplete/);
  assert.throws(() => apply(db, resume), /incomplete/);
});

test("a stale database restore cannot re-enable a draft on an open reader", (t) => {
  const db = file(t);
  apply(db, { seq: 1, target: "D06", change: "restrict" });
  copyFileSync(db, db + ".bak");
  apply(db, { seq: 2, target: "D01", change: "restrict" });
  const reader = settings(["--sync-db", db]);
  assert.equal(triage(q, "employee", reader.snapshot()).draft, null);
  copyFileSync(db + ".bak", db);
  assert.throws(() => reader.snapshot(), /rollback/);
});

test("bounded operator CLI, batch reader and retry agree without printing untrusted fields", (t) => {
  const db = file(t);
  const invoke = (file, args, input) =>
    spawnSync(process.execPath, ["--no-warnings", join(__dirname, "../src", file), ...args], {
      input: JSON.stringify(input),
      encoding: "utf8",
    });
  const applyChange = (command) => invoke("manage.js", [db, "--source"], command);
  const lookup = () => invoke("inbox.js", ["--sync-db", db], { id: "HR-1", question: q });
  assert.equal(lookup().status, 1);
  assert.equal(applyChange(restrict).status, 0);
  assert.equal(JSON.parse(applyChange(restrict).stdout).replayed, true);
  assert.equal(JSON.parse(lookup().stdout).draft, null);
  const bad = applyChange({ ...resume, source: "private contents" });
  assert.equal(bad.status, 1);
  assert.doesNotMatch(bad.stderr, /private contents/);
  assert.equal(applyChange(resume).status, 0);
  assert.deepEqual(JSON.parse(lookup().stdout).citations, ["D01"]);
});

test("impact CLI deduplicates the queue, reports only positions and recalculates on restore", (t) => {
  const db = file(t);
  const fixture = require("node:fs").readFileSync(join(__dirname, "../examples/requests.jsonl"), "utf8");
  const run = (args, input = fixture) =>
    spawnSync(process.execPath, [join(__dirname, "../src/inbox.js"), "--impact", ...args], {
      input,
      encoding: "utf8",
    });
  const inspect = (...options) => JSON.parse(run(["--sync-db", db, ...options]).stdout);
  assert.equal(run([]).status, 1);
  apply(db, restrict);
  const first = inspect();
  assert.deepEqual(first.counts, { checked: 6, held: 1, restored: 0, changed: 0, unchanged: 5 });
  assert.deepEqual(first.rows[0], { position: 1, status: "held", route: "escalate" });
  assert.doesNotMatch(JSON.stringify(first), /HR-|D01|21 calendar|enroll|drafts|handbook/);
  assert.equal(inspect("--people").counts.unchanged, 6);
  assert.throws(() => settings(["--impact", "--sync-db", db]));
  assert.equal(run(["--sync-db", db], "").status, 1);
  apply(db, resume);
  assert.equal(inspect().counts.restored, 1);
});

test("an incomplete stream cannot freeze old access, and a concurrent ledger change emits no batch", async () => {
  const { Readable } = require("node:stream");
  const { run } = require("../src/inbox");
  const rows = [];
  const out = {
    write(text) {
      rows.push(JSON.parse(text));
      return true;
    },
  };
  let closed = false;
  const stream = Readable.from(
    (async function* () {
      yield JSON.stringify({ id: "one", question: q }) + "\n";
      closed = true;
    })(),
  );
  let count = 0;
  const config = {
    audience: "employee",
    snapshot() {
      assert.ok(closed);
      return { sourceEvents: count++ === 0 ? [] : [restrict] };
    },
  };
  await assert.rejects(run(stream, out, config), /changed/);
  assert.deepEqual(rows, []);
  await run(Readable.from([JSON.stringify({ id: "one", question: q })]), out, config);
  assert.equal(rows[0].draft, null);
  assert.deepEqual(rows[0].evidence, []);
});
