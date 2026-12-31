(function () {
  "use strict";
  const { append, read, people, reasons } = window.BriefbasePolicy;
  const { triage, visibleSources } = window.Briefbase;
  const get = (id) => document.getElementById(id);
  const context = () => ({ events, asOf: get("snapshot").value, sourceEvents: window.SourceDesk.events() });
  const name = (id) => people[id].name;
  let events = [];
  let commuter;
  let refresh;

  function clear() {
    for (const id of [
      "policyLog",
      "stepTitle",
      "stepNote",
      "originals",
      "impact",
      "policyError",
      "historyNote",
    ]) {
      get(id).replaceChildren();
    }
    get("exportPolicy").hidden = true;
    get("policyControls").hidden = true;
    get("supersede").checked = false;
    get("confirmTerms").checked = false;
    get("reason").value = "";
  }

  function renderLog(history) {
    get("historyNote").textContent = history.length
      ? "Latest decision first · Times in UTC"
      : "No proposals yet.";
    for (const item of history.slice().reverse()) {
      const row = document.createElement("li");
      const title = document.createElement("strong");
      const text = document.createElement("p");
      const time = document.createElement("time");
      title.textContent = item.id + " · " + item.state + " · " + name(item.actor);
      text.textContent =
        "$" + item.amount + " from " + item.effective + (item.reason ? " · " + reasons[item.reason] : "");
      time.dateTime = item.at;
      time.textContent = item.at.slice(0, 19).replace("T", " ") + " UTC";
      row.append(title, text, time);
      get("policyLog").append(row);
    }
    get("exportPolicy").hidden = !history.length;
  }

  function render() {
    const audience = get("audience").value;
    const { current, history } = read(events, context().asOf);
    const result = triage(commuter, audience, context());
    get("impact").className = "decision " + result.status;
    get("impact").textContent = result.draft
      ? "Cited draft · " + result.citations[0] + " — " + result.draft
      : "On hold · " + result.explanation;
    const personnel = audience === "people";
    if (result.reason === "offline") {
      get("restricted").hidden = true;
      get("historyNote").textContent = "Restore Drive sync in Source checks to review the policy.";
      return;
    }
    get("restricted").hidden = personnel;
    get("policyControls").hidden = !personnel;
    if (!personnel) {
      get("historyNote").textContent = "Decision history is available in the People Ops view.";
      return;
    }
    renderLog(history);
    for (const source of visibleSources("people").filter((s) => s.topic === "transit")) {
      const row = document.createElement("p");
      row.textContent = source.id + " · " + source.provider + " — " + source.text;
      get("originals").append(row);
    }
    const pending = current?.state === "pending";
    const approved = current?.state === "approved";
    get("propose").hidden = pending || approved;
    get("decisionForm").hidden = !pending && !approved;
    get("approveBlock").hidden = !pending;
    get("stopPolicy").textContent = pending ? "Reject proposal" : "Revoke approval";
    if (pending || approved) {
      get("stepTitle").textContent =
        current.id + (pending ? " · Independent review" : " · Approved replacement");
      get("stepNote").textContent =
        name(current.owner) +
        " proposed $" +
        current.amount +
        " per month from " +
        current.effective +
        " through 2026-09-30. " +
        (pending
          ? "A different reviewer must confirm."
          : name(current.reviewer) + " approved. Switch the snapshot to test the start and expiry dates.");
    } else {
      get("stepTitle").textContent = "Propose a replacement";
      get("stepNote").textContent =
        "Choose one of the documented amounts. A proposal alone cannot unblock a reply.";
    }
  }

  function submit(command) {
    try {
      if (get("audience").value !== "people") throw Error("Switch to the People Ops view.");
      if (window.BriefbaseSync.state(context().sourceEvents).Drive) throw Error("Restore Drive sync first.");
      events = append(events, { ...command, expected: events.length });
      refresh();
      get("status").textContent = "Policy step recorded. Inbox decisions recalculated.";
      get("impact").tabIndex = -1;
      get("impact").focus();
    } catch (error) {
      get("policyError").textContent = error.message;
    }
  }

  function init(question, renderPage) {
    commuter = question;
    refresh = renderPage;
    for (const [id, actor] of Object.entries(people)) {
      if (actor.roles.includes("owner")) get("owner").add(new Option(actor.name, id));
      if (actor.roles.includes("reviewer")) get("policyReviewer").add(new Option(actor.name, id));
    }
    get("reason").add(new Option("Choose a reason", ""));
    for (const [id, reason] of Object.entries(reasons)) get("reason").add(new Option(reason, id));
    get("switchPeople").onclick = () => {
      get("audience").value = "people";
      get("audience").dispatchEvent(new Event("change"));
      get(get("propose").hidden ? "policyReviewer" : "owner").focus();
    };
    for (const key of ["owner", "effective", "amount"]) {
      get(key).onchange = () => {
        get("supersede").checked = false;
        get("policyError").textContent = "";
      };
    }
    get("policyReviewer").onchange = () => {
      get("confirmTerms").checked = false;
      get("reason").value = "";
      get("policyError").textContent = "";
    };
    get("propose").onsubmit = (event) => {
      event.preventDefault();
      submit({
        type: "propose",
        actor: get("owner").value,
        amount: Number(get("amount").value),
        effective: get("effective").value,
        supersedes: get("supersede").checked ? ["D02", "G02"] : [],
      });
    };
    get("decisionForm").onsubmit = (event) => event.preventDefault();
    get("approvePolicy").onclick = () =>
      submit({
        type: "approve",
        actor: get("policyReviewer").value,
        confirmed: get("confirmTerms").checked,
      });
    get("stopPolicy").onclick = () =>
      submit({
        type: read(events).current.state === "pending" ? "reject" : "revoke",
        actor: get("policyReviewer").value,
        reason: get("reason").value,
      });
    get("exportPolicy").onclick = () => {
      if (get("audience").value !== "people" || window.BriefbaseSync.state(context().sourceEvents).Drive) return;
      const { date, history } = read(events, context().asOf);
      const a = document.createElement("a");
      a.download = "commuter-review-" + history.length + ".json";
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify({ date, history }, null, 2)], { type: "application/json" }),
      );
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
  }
  window.BriefbaseDesk = { init, clear, context, render };
})();
