(function () {
  "use strict";
  // A handbook and its summaries share a topic boundary. Suspending Drive
  // withholds dependent copies even when a chat or email is still reachable.
  const controls = {
    D01: { title: "Enrollment handbook", topic: "enroll" },
    D06: { title: "Leave handbook", topic: "leave" },
    Drive: { title: "Drive sync", topics: ["enroll", "leave", "payroll", "home", "transit"] },
  };
  const limit = 500;

  function validate(e) {
    if (
      !e ||
      typeof e !== "object" ||
      Array.isArray(e) ||
      Object.keys(e).length !== 3 ||
      !["seq", "target", "change"].every((k) => Object.hasOwn(e, k)) ||
      !Number.isSafeInteger(e.seq) ||
      e.seq < 1 ||
      e.seq > limit ||
      typeof e.target !== "string" ||
      !Object.hasOwn(controls, e.target) ||
      !(e.target === "Drive" ? ["pause", "resume"] : ["restrict", "restore"]).includes(e.change)
    ) {
      throw Error("Check the source sequence, target and change.");
    }
  }

  function state(events = []) {
    if (!Array.isArray(events) || events.length > limit) throw Error("Invalid source history.");
    const flags = { D01: false, D06: false, Drive: false };
    for (const [index, event] of events.entries()) {
      validate(event);
      if (event.seq !== index + 1) throw Error("Source history is incomplete.");
      const on = ["pause", "restrict"].includes(event.change);
      if (flags[event.target] === on) throw Error("Source change does not match its current state.");
      flags[event.target] = on;
    }
    return flags;
  }

  function append(events, command) {
    state(events);
    validate(command);
    const at = events[command.seq - 1];
    if (at) {
      if (at.target !== command.target || at.change !== command.change)
        throw Error("Source sequence was already used for another change.");
      return events;
    }
    const next = [...events, { seq: command.seq, target: command.target, change: command.change }];
    state(next);
    return next;
  }

  function scope(events, audience) {
    if (!["employee", "people"].includes(audience)) throw Error("Unknown audience.");
    const flags = state(events);
    const restricted = new Set(["D01", "D06"].filter((id) => flags[id]).map((id) => controls[id].topic));
    function blocked(topic) {
      if (flags.Drive && controls.Drive.topics.includes(topic)) return "offline";
      if (restricted.has(topic) && audience !== "people") return "unavailable";
      return null;
    }
    return {
      blocked,
      filter: (sources) =>
        sources
          .filter((s) => !blocked(s.topic))
          .map((s) => (restricted.has(s.topic) ? { ...s, access: "people" } : s)),
    };
  }

  // Impact reports deliberately exclude prompts, answer text and source IDs.
  function compare(before, after) {
    if (before.length !== after.length) throw Error("Use the same request set.");
    const counts = { checked: before.length, held: 0, restored: 0, changed: 0, unchanged: 0 };
    const rows = before.map((old, i) => {
      const next = after[i];
      if (old.id !== next.id || old.result.audience !== next.result.audience)
        throw Error("Use the same request order and audience.");
      const a = old.result,
        b = next.result;
      const status =
        a.draft && !b.draft
          ? "held"
          : b.draft && !a.draft
            ? "restored"
            : a.reason !== b.reason || a.citations[0] !== b.citations[0] || a.draft !== b.draft
              ? "changed"
              : "unchanged";
      counts[status]++;
      return { position: i + 1, status, route: b.status };
    });
    return { counts, rows };
  }

  const api = { controls, state, append, scope, compare, limit };
  if (typeof module !== "undefined") module.exports = api;
  else window.BriefbaseSync = api;
})();
