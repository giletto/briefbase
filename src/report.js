"use strict";
const { lines } = require("./lines");
const { dates } = require("./policy");

async function report() {
  // Use a fixed vocabulary. Questions, excerpts and caller-provided IDs stay out of summaries.
  const teams = new Map(["Benefits", "Payroll", "Workplace", "People Ops"].map(team =>
    [team, { draft: 0, escalate: 0 }]));
  let asOf;
  let total = 0;
  let drafts = 0;
  for await (const line of lines(process.stdin)) {
    const item = JSON.parse(line);
    if (!dates.includes(item.asOf)) throw new Error("Unknown snapshot");
    asOf ??= item.asOf;
    if (!teams.has(item.team) || !["draft", "escalate"].includes(item.status)
      || item.asOf !== asOf || item.audience !== "employee") throw new Error("Unexpected decision");
    teams.get(item.team)[item.status]++;
    if (item.status === "draft") drafts++;
    total++;
  }
  if (!total) throw new Error("Empty batch");
  console.log("## Employee support · " + asOf);
  console.log("\nFictional queue · " + total + " unique requests · " + drafts + " drafts · " + (total - drafts) + " escalations\n");
  console.log("| Team | Drafts | Review |\n| --- | ---: | ---: |");
  for (const [name, counts] of teams) {
    console.log("| " + name + " | " + counts.draft + " | " + counts.escalate + " |");
  }
}
report().catch(() => {
  console.error("Expected a nonempty stream of employee decisions from inbox.js.");
  process.exitCode = 1;
});
