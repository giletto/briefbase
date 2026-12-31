(function () {
  "use strict";
  const sync = window.BriefbaseSync;
  const get = (id) => document.getElementById(id);
  let events = [];
  const names = { restrict: "Restrict", restore: "Restore", pause: "Pause sync", resume: "Resume sync" };
  const results = { changed: "Route changed", held: "Draft held", restored: "Draft restored" };
  function make(tag, content, cls) {
    const n = document.createElement(tag);
    n.textContent = content;
    if (cls) n.className = cls;
    return n;
  }

  function refreshNotice(active) {
    const flags = sync.state(events);
    const n = Object.values(flags).filter(Boolean).length;
    const notice = get("sourceNotice");
    notice.hidden = !n || active;
    notice.textContent = flags.Drive
      ? "Drive sync paused. Dependent replies are on hold. Open source checks →"
      : n + " restricted handbook" + (n === 1 ? "" : "s") + " · Review source checks →";
    for (const id of ["connectors", "syncHistory", "diffRows", "syncStatus", "syncError"])
      get(id).replaceChildren();
    get("syncExport").hidden = true;
    get("syncExport").onclick = null;
  }

  function render(inbox, context, refresh, visit) {
    const audience = get("audience").value;
    const flags = sync.state(events);
    for (const [target, info] of Object.entries(sync.controls)) {
      const paused = flags[target];
      const drive = target === "Drive";
      const change = drive ? (paused ? "resume" : "pause") : paused ? "restore" : "restrict";
      const status = drive
        ? paused
          ? "Out of sync"
          : "Current"
        : paused
          ? "People Ops only"
          : "Available to employees";
      const row = make("div", "", "syncRow");
      const text = make("div", "");
      text.append(make("strong", info.title), make("small", status));
      const button = make("button", names[change], "secondary");
      button.id = "toggle-" + target;
      button.setAttribute("aria-label", names[change] + " · " + info.title);
      button.disabled = events.length >= sync.limit;
      button.onclick = () => {
        try {
          events = sync.append(events, { seq: events.length + 1, target, change });
          refresh();
          get(button.id).focus({ preventScroll: true });
        } catch (error) {
          get("syncError").textContent = error.message;
        }
      };
      row.append(text, button);
      get("connectors").append(row);
    }
    if (!events.length) {
      get("syncStatus").textContent =
        "No changes yet. Restrict the enrollment handbook to test which drafts depend on it.";
      get("syncHistory").append(make("li", "Initial snapshot"));
      return;
    }
    if (events.length === sync.limit)
      get("syncError").textContent = "Session limit reached. Reload to start again.";
    for (const e of events.slice(-6).reverse()) {
      get("syncHistory").append(
        make("li", e.seq + " · " + sync.controls[e.target].title + " · " + names[e.change]),
      );
    }
    // Rebuild both snapshots in the currently selected scope. Never cache
    // answer text or reuse a privileged diff after an audience switch.
    const report = window.Briefbase.impact(inbox, audience, context);
    const c = report.counts;
    get("syncStatus").textContent =
      "Latest change · " +
      c.checked +
      " checked · " +
      c.held +
      " held · " +
      c.restored +
      " restored · " +
      c.changed +
      " rerouted · " +
      c.unchanged +
      " unchanged";
    for (const row of report.rows.filter((r) => r.status !== "unchanged")) {
      const item = inbox[row.position - 1];
      const button = make("button", item.id + " · " + item.title + " →", "syncVisit");
      button.append(make("small", results[row.status]));
      button.onclick = () => visit(item.id);
      get("diffRows").append(button);
    }
    if (c.unchanged === c.checked)
      get("diffRows").append(make("p", "All decisions are unchanged for this audience.", "note"));
    get("syncExport").hidden = false;
    get("syncExport").onclick = () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
      a.download = "inbox-impact-" + events.length + ".json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  }
  window.SourceDesk = { events: () => events, refreshNotice, render };
})();
