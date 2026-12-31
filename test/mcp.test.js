"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { join } = require("node:path");
const { once } = require("node:events");
const { createInterface } = require("node:readline");
const { triage } = require("../src/triage");

function session(t, ...args) {
  const child = spawn(process.execPath, [join(__dirname, "../src/server.js"), ...args], { stdio: "pipe" });
  const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const closed = once(child, "close");
  let stderr = "";
  child.stderr.on("data", chunk => { stderr += chunk; });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  let id = 0;
  const write = message => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
  async function request(method, params) {
    write({ id: ++id, method, params });
    const reply = await output.next();
    assert.ok(!reply.done);
    const result = JSON.parse(reply.value);
    assert.equal(result.jsonrpc, "2.0");
    assert.equal(result.id, id);
    return result;
  }
  async function initialize(protocolVersion = "2025-06-18") {
    const reply = await request("initialize", {
      protocolVersion, capabilities: {}, clientInfo: { name: "briefbase-test", version: "1.0" }
    });
    assert.equal(reply.result.protocolVersion, "2025-06-18");
    assert.equal(reply.result.capabilities.tools.listChanged, false);
    write({ method: "notifications/initialized" });
  }
  async function finish() {
    child.stdin.end();
    assert.deepEqual(await closed, [0, null]);
    // Node 22 writes its SQLite experimental notice on first use.
    const extra = stderr.split("\n").filter(line => line &&
      !/^\(node:\d+\) ExperimentalWarning: SQLite is an experimental feature/.test(line) &&
      !/^\(Use .*--trace-warnings/.test(line));
    assert.deepEqual(extra, []);
    assert.equal((await output.next()).done, true);
  }
  return { request, initialize, finish, output, child };
}

const call = question => ({ name: "triage_request", arguments: { question } });
const options = { timeout: 5000 };
test("stdio negotiation, tool discovery, citation parity, ping and clean EOF", options, async t => {
  const client = session(t);
  await client.initialize("unsupported-revision");
  const { result } = await client.request("tools/list");
  assert.deepEqual(result.tools.map(t => t.name), ["triage_request"]);
  assert.equal(result.tools[0].annotations.readOnlyHint, true);
  assert.equal(result.tools[0].inputSchema.additionalProperties, false);
  const question = "How many unused vacation days roll over?";
  const { result: response } = await client.request("tools/call", call(question));
  assert.deepEqual(response.structuredContent, triage(question));
  assert.deepEqual(JSON.parse(response.content[0].text), response.structuredContent);
  assert.deepEqual((await client.request("ping")).result, {});
  await client.finish();
});
test("blocked calls, malformed input and unsupported methods do not poison a session", options, async t => {
  const client = session(t);
  client.child.stdin.write("broken\n");
  assert.equal(JSON.parse((await client.output.next()).value).error.code, -32700);
  assert.equal((await client.request("tools/list")).error.code, -32002);
  assert.equal((await client.request("initialize", {})).error.code, -32602);
  await client.initialize();
  assert.equal((await client.request("tools/delete")).error.code, -32601);
  for (const params of [
    call(" "), call(4), call("a".repeat(501)), { name: "send" },
    { name: "triage_request", arguments: { question: "payroll correction", audience: "people" } }
  ]) {
    assert.equal((await client.request("tools/call", params)).error.code, -32602);
  }
  const response = await client.request("tools/call", call("Payroll correction?"));
  assert.deepEqual(response.result.structuredContent.evidence, []);
  await client.finish();
});
test("only the launching process can select a different audience", options, async t => {
  const client = session(t, "--people");
  await client.initialize();
  const response = await client.request("tools/call", call("Payroll correction?"));
  assert.deepEqual(response.result.structuredContent.citations, ["D03"]);
  await client.finish();
});

test("an open MCP client drops restricted summaries and stale evidence on the next call", options, async t => {
  const {mkdtempSync, rmSync, renameSync} = require("node:fs");
  const {tmpdir} = require("node:os");
  const {apply} = require("../src/sync-store");
  const dir = mkdtempSync(join(tmpdir(),"briefbase-sources-"));
  t.after(()=>rmSync(dir,{recursive:true}));
  const db = join(dir,"sources.sqlite");
  apply(db,{seq:1,target:"D06",change:"restrict"});
  const client = session(t, "--sync-db", db);
  await client.initialize();
  const query = () => client.request("tools/call",call("When do I enroll in benefits?"));
  assert.deepEqual((await query()).result.structuredContent.citations,["D01"]);
  apply(db,{seq:2,target:"D01",change:"restrict"});
  const response = await query();
  assert.equal(response.result.structuredContent.draft,null);
  assert.doesNotMatch(JSON.stringify(response),/D01|S01|G01|21 calendar|30 days/);
  const injected = call("When do I enroll in benefits?");
  injected.arguments.sourceEvents=[];
  assert.equal((await client.request("tools/call",injected)).error.code,-32602);
  apply(db,{seq:3,target:"D01",change:"restore"});
  assert.deepEqual((await query()).result.structuredContent.citations,["D01"]);
  apply(db,{seq:4,target:"Drive",change:"pause"});
  assert.equal((await query()).result.structuredContent.reason,"offline");
  renameSync(db,join(dir,"paused.sqlite"));
  assert.equal((await query()).error.code,-32603);
  await client.finish();
});

test("one open MCP connection observes approval, revocation, and loss of its read-only ledger", options, async t => {
  const { mkdtempSync, rmSync, renameSync } = require("node:fs");
  const { tmpdir } = require("node:os");
  const { record } = require("../src/policy-store");
  const dir = mkdtempSync(join(tmpdir(), "briefbase-mcp-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const db = join(dir, "policy.sqlite");
  record(db, { type: "propose", actor: "ari", expected: 0, amount: 60, effective: "2026-06-15", supersedes: ["D02","G02"] });
  const client = session(t, "--policy-db", db);
  await client.initialize();
  const lookup = () => client.request("tools/call", call("How much is the transit allowance?"));
  assert.equal((await lookup()).result.structuredContent.reason, "conflict");
  for (const extra of [{ asOf: "2026-07-01" }, { events: [] }, { audience: "people" }, { actor: "ari" }]) {
    const params = call("How much is the transit allowance?");
    Object.assign(params.arguments, extra);
    assert.equal((await client.request("tools/call", params)).error.code, -32602);
  }
  record(db, { type: "approve", actor: "dana", expected: 1, confirmed: true });
  assert.deepEqual((await lookup()).result.structuredContent.citations, ["P01"]);
  record(db, { type: "revoke", actor: "dana", expected: 2, reason: "evidence" });
  assert.equal((await lookup()).result.structuredContent.reason, "revoked");
  renameSync(db, join(dir, "offline.sqlite"));
  const failure = await lookup();
  assert.equal(failure.error.code, -32603);
  assert.doesNotMatch(JSON.stringify(failure), /P01|sqlite|\$60/);
  await client.finish();
});
