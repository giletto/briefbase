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
    assert.equal(stderr, "");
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
