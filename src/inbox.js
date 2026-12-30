"use strict";
const { lines, send } = require("./lines");
const { settings } = require("./policy-store");
const { triage } = require("./triage");

async function run(input, output, audience, context) {
  const seen = new Map();
  let row = 0;
  for await (const line of lines(input)) {
    if (++row > 1000) throw new Error("Maximum batch size is 1,000 rows.");
    let item;
    try {
      item = JSON.parse(line);
    } catch {
      throw new Error("Invalid JSON on record " + row + ".");
    }
    if (!item || typeof item.id !== "string" || !/^[\w.-]{1,64}$/.test(item.id)
      || Object.keys(item).some(key => key !== "id" && key !== "question")) {
      throw new Error("Expected id and question on record " + row + ".");
    }
    if (seen.has(item.id) && seen.get(item.id).question !== item.question) {
      throw new Error("Conflicting request ID on record " + row + ".");
    }
    if (!seen.has(item.id)) {
      const result = triage(item.question, audience, context);
      seen.set(item.id, { question: item.question, result });
    }
  }
  for (const [id, { result }] of seen) await send(output, { id, ...result });
}

async function main() {
  let config, context;
  try {
    config = settings(process.argv.slice(2));
    context = config.snapshot();
  } catch {
    throw Error("Check the audience, snapshot and read-only policy database.");
  }
  await run(process.stdin, process.stdout, config.audience, context);
}
main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
