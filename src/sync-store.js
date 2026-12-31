"use strict";
const { DatabaseSync } = require("node:sqlite");
const sync = require("./sync");

function connection(path, readOnly) {
  if (typeof path !== "string" || path.length <= 7 || !path.endsWith(".sqlite"))
    throw Error("Use a dedicated .sqlite file.");
  const db = new DatabaseSync(path, { readOnly });
  db.exec("PRAGMA busy_timeout=3000");
  return db;
}

function read(db) {
  const rows = db
    .prepare("SELECT seq, target, change FROM source_events ORDER BY seq LIMIT ?")
    .all(sync.limit + 1);
  const cursor = db.prepare("SELECT seq FROM source_cursor WHERE id=1").get();
  if (!cursor || rows.length !== cursor.seq) throw Error("Source history is incomplete.");
  sync.state(rows);
  return rows;
}

function load(path) {
  const db = connection(path, true);
  try {
    db.exec("BEGIN");
    const events = read(db);
    db.exec("COMMIT");
    return events;
  } finally {
    db.close();
  }
}

function apply(path, command) {
  const db = connection(path, false);
  try {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(`CREATE TABLE IF NOT EXISTS source_events(
        seq INTEGER PRIMARY KEY, target TEXT NOT NULL, change TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS source_cursor(id INTEGER PRIMARY KEY CHECK(id=1), seq INTEGER NOT NULL) STRICT;
      INSERT OR IGNORE INTO source_cursor VALUES(1,0);`);
      const events = read(db);
      const next = sync.append(events, command);
      if (next !== events) {
        db.prepare("INSERT INTO source_events VALUES(?,?,?)").run(
          command.seq,
          command.target,
          command.change,
        );
        db.prepare("UPDATE source_cursor SET seq=? WHERE id=1").run(command.seq);
      }
      db.exec("COMMIT");
      return { seq: next.length, replayed: next === events, flags: sync.state(next) };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    db.close();
  }
}
module.exports = { load, apply };
