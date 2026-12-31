import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
// Run this optional check from the repository root. The SDK and the test
// process live in a separate temporary directory. See docs/operations.md.
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
const server = resolve("src/server.js");
const local = createRequire(server);
const { record } = local("./policy-store");
const { apply } = local("./sync-store");
const dir = mkdtempSync(join(tmpdir(), "briefbase-client-"));
try {
  const policy = join(dir, "policy.sqlite");
  const source = join(dir, "source.sqlite");
  apply(source, { seq: 1, target: "D06", change: "restrict" });
  record(policy, {
    type: "propose",
    expected: 0,
    actor: "ari",
    amount: 80,
    effective: "2026-07-01",
    supersedes: ["D02", "G02"],
  });
  const client = new Client({ name: "briefbase-queue-review", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [server, "--as-of", "2026-07-01", "--policy-db", policy, "--sync-db", source],
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name),
      ["triage_request"],
    );
    const ask = async (question) =>
      (await client.callTool({ name: "triage_request", arguments: { question } })).structuredContent;
    const q = "How long to enroll in benefits?",
      c = "How much is my monthly transit allowance?";
    assert.deepEqual((await ask(q)).citations, ["D01"]);
    assert.deepEqual((await ask("Who signs off payroll corrections?")).evidence, []);
    assert.equal((await ask(c)).reason, "conflict");
    record(policy, { type: "approve", expected: 1, actor: "dana", confirmed: true });
    assert.deepEqual((await ask(c)).citations, ["P01"]);
    apply(source, { seq: 2, target: "D01", change: "restrict" });
    assert.deepEqual((await ask(q)).evidence, []);
    apply(source, { seq: 3, target: "Drive", change: "pause" });
    assert.equal((await ask(c)).reason, "offline");
    record(policy, { type: "revoke", expected: 2, actor: "dana", reason: "budget" });
    apply(source, { seq: 4, target: "Drive", change: "resume" });
    assert.equal((await ask(c)).reason, "revoked");
    assert.equal((await ask(q)).reason, "unavailable");
    apply(source, { seq: 5, target: "D01", change: "restore" });
    assert.deepEqual((await ask(q)).citations, ["D01"]);
    assert.equal((await ask(c)).draft, null);
    console.log(
      "SDK one persistent connection passed discovery and ten lookups with two SQLite ledgers, including offline revocation and restored access.",
    );
  } finally {
    await client.close();
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
