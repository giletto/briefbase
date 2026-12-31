"use strict";
const { lines, send } = require("./lines");
const { settings } = require("./policy-store");
const { triage, impact } = require("./triage");
const { isDeepStrictEqual } = require("node:util");

async function run(input, output, config) {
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
    if (
      !item ||
      typeof item.id !== "string" ||
      !/^[\w.-]{1,64}$/.test(item.id) ||
      typeof item.question !== "string" ||
      !item.question.trim() ||
      item.question.length > 500 ||
      Object.keys(item).some((key) => key !== "id" && key !== "question")
    ) {
      throw new Error("Expected id and question on record " + row + ".");
    }
    if (seen.has(item.id) && seen.get(item.id).question !== item.question) {
      throw new Error("Conflicting request ID on record " + row + ".");
    }
    if (!seen.has(item.id)) seen.set(item.id, item);
  }
  // An input stream can stay open for minutes. Resolve the ledgers only
  // after the last request, then recheck before releasing the first row.
  const read = () => {
    try {
      return config.snapshot();
    } catch {
      throw Error("Check the audience, date and configured ledgers.");
    }
  };
  const context = read();
  const inbox = [...seen.values()];
  const results = config.impact
    ? [impact(inbox, config.audience, context)]
    : inbox.map(({ id, question }) => ({ id, ...triage(question, config.audience, context) }));
  if (!isDeepStrictEqual(context, read())) throw Error("Source or policy changed. Rerun the batch.");
  for (const row of results) await send(output, row);
}

async function main() {
  let config;
  try {
    config = settings(process.argv.slice(2), { batch: true });
  } catch {
    throw Error("Check the audience, date and database options. Use --impact with --sync-db.");
  }
  await run(process.stdin, process.stdout, config);
}
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { run };
