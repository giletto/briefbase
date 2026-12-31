"use strict";
const { load, record } = require("./policy-store");
const { read } = require("./policy");

async function main() {
  process.umask(0o077);
  const [path, mode] = process.argv.slice(2);
  if (process.argv.length > 4 || (mode !== undefined && !["--show","--source"].includes(mode))) {
    throw Error("Use node src/manage.js ledger.sqlite [--show|--source].");
  }
  if (mode === "--show") return read(load(path));
  const data = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 4096) throw Error("Policy command exceeds 4 KiB.");
    data.push(chunk);
  }
  const command = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(data)));
  if (mode === "--source") return require("./sync-store").apply(path, command);
  return record(path, command);
}
main()
  .then((result) => console.log(JSON.stringify(result, null, 2)))
  .catch((error) => {
    // Do not echo a bad input, a file path or SQLite details.
    console.error(
      error instanceof SyntaxError || error.code || error instanceof TypeError
        ? "Invalid input or policy store. Check the JSON command and database."
        : error.message,
    );
    process.exitCode = 1;
  });
