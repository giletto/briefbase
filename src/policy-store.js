"use strict";
const { parseArgs } = require("node:util");
const { append, read, dates } = require("./policy");

function open(path, readOnly) {
  if (typeof path !== "string" || path.length <= 7 || !path.endsWith(".sqlite"))
    throw Error("Use a dedicated .sqlite file.");
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(path, { readOnly });
  db.exec("PRAGMA busy_timeout=3000");
  return db;
}

function history(db) {
  const rows = db.prepare("SELECT step, event FROM decisions ORDER BY step LIMIT 101").all();
  const events = rows.map(({ step, event }, index) => {
    if (step !== index + 1) throw Error("Policy history is incomplete.");
    return JSON.parse(event);
  });
  read(events);
  return events;
}

function load(path) {
  const db = open(path, true);
  try {
    return history(db);
  } finally {
    db.close();
  }
}

function record(path, command) {
  const db = open(path, false);
  try {
    db.exec("CREATE TABLE IF NOT EXISTS decisions (step INTEGER PRIMARY KEY, event TEXT NOT NULL) STRICT");
    db.exec("BEGIN IMMEDIATE");
    try {
      const events = append(history(db), command);
      db.prepare("INSERT INTO decisions(step, event) VALUES (?, ?)").run(
        events.length,
        JSON.stringify(events.at(-1)),
      );
      db.exec("COMMIT");
      return read(events);
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    db.close();
  }
}

// Options belong to the launching process. A tool call cannot choose an
// audience, policy date, file, or event. Read-only clients never create a DB.
function settings(args) {
  const { values } = parseArgs({
    args,
    options: {
      people: { type: "boolean" },
      "as-of": { type: "string" },
      "policy-db": { type: "string" },
    },
  });
  const audience = values.people ? "people" : "employee";
  const asOf = values["as-of"] ?? dates[0];
  if (!dates.includes(asOf)) throw Error("Unsupported policy snapshot.");
  const path = values["policy-db"];
  const snapshot = () => ({ asOf, events: path === undefined ? [] : load(path) });
  return { audience, snapshot };
}

module.exports = { load, record, settings };
