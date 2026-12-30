"use strict";
const { lines, send, getAudience } = require("./lines");
const { triage } = require("./triage");

async function run(input, output, audience) {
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
      const result = triage(item.question, audience);
      seen.set(item.id, { question: item.question, result });
    }
  }
  for (const [id, { result }] of seen) await send(output, { id, ...result });
}

async function main() {
  await run(process.stdin, process.stdout, getAudience(process.argv.slice(2)));
}
main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
