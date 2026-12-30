"use strict";
const { once } = require("node:events");

async function* lines(input) {
  input.setEncoding("utf8");
  let pending = "";
  for await (const chunk of input) {
    const parts = (pending + chunk).split("\n");
    pending = parts.pop();
    for (const line of parts) {
      if (line.length > 65536) throw new RangeError("Line too long.");
      if (line.trim()) yield line;
    }
    if (pending.length > 65536) throw new RangeError("Line too long.");
  }
  if (pending.trim()) yield pending;
}

async function send(output, value) {
  if (!output.write(JSON.stringify(value) + "\n")) await once(output, "drain");
}

module.exports = { lines, send };
