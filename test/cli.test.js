"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

function batch(input, ...args) {
  return spawnSync(process.execPath, [join(__dirname, "../src/inbox.js"), ...args], { input, encoding: "utf8", timeout: 5000 });
}
const fixture = readFileSync(join(__dirname, "../examples/requests.jsonl"), "utf8");
test("batch deduplicates retries, preserves order and omits the raw question", () => {
  const result = batch(fixture);
  assert.equal(result.status, 0);
  const rows = result.stdout.trim().split("\n").map(JSON.parse);
  assert.equal(rows.length, 6);
  assert.equal(rows.filter(r => r.draft).length, 2);
  assert.equal(rows[0].id, "HR-106");
  assert.equal(rows[5].id, "HR-101");
  assert.ok(rows.every(r => !("question" in r)));
});
test("People Ops changes only the authorized audience", () => {
  const result = batch(fixture, "--people");
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout.split("\n")[2]).citations[0], "D03");
});
for (const [label, invalid] of [
  ["conflicting retry", '{"id":"HR-106","question":"private phrase"}'],
  ["unauthorized field", '{"id":"1","question":"private phrase","audience":"people"}'],
  ["invalid request", '{"id":"1","question":false}'],
  ["malformed JSON", "private phrase"],
  ["oversized line", "x".repeat(65537)],
  ["oversized batch", '{"id":"1","question":"private phrase"}\n'.repeat(1001)]
]) {
  test("rejects " + label + " before writing any rows", () => {
    const result = batch(fixture + invalid);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.doesNotMatch(result.stderr, /private phrase/);
  });
}
function summarize(input) {
  return spawnSync(process.execPath, [join(__dirname, "../src/report.js")], { input, encoding: "utf8", timeout: 5000 });
}
test("job report exposes team totals without case details", () => {
  const result = summarize(batch(fixture).stdout);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /6 unique requests · 2 drafts · 4 escalations/);
  assert.match(result.stdout, /Benefits \| 1 \| 1/);
  assert.doesNotMatch(result.stdout, /HR-106|calendar days|commuter|D01|21/);
});
test("job report rejects empty, private and malformed output", () => {
  for (const input of ["", batch(fixture, "--people").stdout, "bad input"]) {
    const result = summarize(input);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.doesNotMatch(result.stderr, /bad input/);
  }
});

test("the report accepts one supported snapshot and rejects mixed dates", () => {
  const query = JSON.stringify({ id: "HR-7", question: "How much is the home office allowance?" });
  const original = batch(query);
  const july = batch(query, "--as-of", "2026-07-01");
  assert.equal(july.status, 0);
  const report = input => spawnSync(process.execPath, [join(__dirname, "../src/report.js")], { input, encoding: "utf8" });
  assert.match(report(july.stdout).stdout, /2026-07-01/);
  for (const bad of [original.stdout + july.stdout, july.stdout.replace("2026-07-01","2027-07-01")]) {
    const result = report(bad);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
  }
});
