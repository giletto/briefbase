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
      const command = window.AccessPreview.nextEvent(events, target);
      const change = command.change;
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
          events = sync.append(events, command);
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
  function openPreview(inbox, context, refresh) {
    const dialog = get("accessPreview");
    const select = get("previewTarget");
    const audience = get("audience").value;
    const original = context();
    const size = inbox.length;
    const action = get("applyPreview");
    let proposal;
    get("previewAudience").textContent = get("audience").selectedOptions[0].text +
      " · " + size + " requests · " + original.asOf;
    select.replaceChildren();
    for (const [id, control] of Object.entries(sync.controls)) {
      const event = window.AccessPreview.nextEvent(events, id);
      select.add(new Option(names[event.change] + " · " + control.title, id));
    }
    function update() {
      action.disabled = true;
      get("previewError").textContent = "";
      get("projectedRows").replaceChildren();
      get("providerDelta").replaceChildren();
      get("draftDelta").textContent = "";
      get("impactSummary").textContent = "";
      if (events.length >= sync.limit) {
        get("previewError").textContent = "Session limit reached. Reload to start again.";
        return;
      }
      proposal = window.AccessPreview.preview(inbox, audience, original, select.value);
      const {counts, providers, rows, prior, ready} = proposal;
      get("draftDelta").textContent = prior + " → " + ready;
      get("impactSummary").textContent = counts.held + " held · " + counts.restored +
        " restored · " + counts.changed + " rerouted · " + counts.unchanged + " unchanged";
      for (const {name, before, after} of providers) {
        const item = make("div", "", before === after ? "" : "affected");
        item.append(make("span", name), make("b", before + " → " + after));
        get("providerDelta").append(item);
      }
      for (const row of rows) {
        const item = make("div", "", row.status);
        item.append(make("span", "Request " + row.position), make("b", results[row.status] ||
          (row.route === "draft" ? "Keep draft" : "Keep in review")));
        get("projectedRows").append(item);
      }
      action.disabled = false;
    }
    select.onchange = update;
    action.onclick = () => {
      const now = context();
      if (get("audience").value !== audience || now.sourceEvents !== original.sourceEvents ||
          now.events !== original.events || now.asOf !== original.asOf || size !== inbox.length ||
          select.value !== proposal.command.target) {
        action.disabled = true;
        get("previewError").textContent = "The queue changed. Close and preview again.";
        return;
      }
      events = sync.append(events, proposal.command);
      dialog.close();
      if (location.hash === "#sync") refresh();
      else location.hash = "sync";
    };
    get("closePreview").onclick = get("cancelPreview").onclick = () => dialog.close();
    dialog.onclose = () => {
      // The browser queues close events. A newer preview may already be open.
      if (dialog.open) return;
      select.onchange = action.onclick = null;
      for (const id of ["projectedRows", "providerDelta", "draftDelta", "impactSummary", "previewAudience"])
        get(id).replaceChildren();
    };
    update();
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  window.SourceDesk = { events: () => events, refreshNotice, render, openPreview };
})();
