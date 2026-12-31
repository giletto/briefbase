"use strict";
const { triage, visibleSources } = window.Briefbase;
const byId = id => document.getElementById(id);

const desk = window.BriefbaseDesk;
const inbox = [
  ["HR-106", "Mia Chen", "09:42", "Benefits enrollment", "I just started this week. How long do I have to enroll in benefits?"],
  ["HR-105", "Eli Reed", "09:24", "Commuter allowance", "What's the monthly transit pass allowance?"],
  ["HR-104", "Sam Okafor", "09:05", "Payroll corrections", "Who signs off on a late payroll correction?"],
  ["HR-103", "Noah Bell", "08:58", "Vacation rollover", "How many vacation days can I carry over into next year?"],
  ["HR-102", "Lena Kim", "08:30", "Home office setup", "Can I still claim the home office allowance?"],
  ["HR-101", "Ida Cruz", "08:12", "Relocation support", "Is relocation assistance available?"]
].map(([id, author, time, title, question]) => ({ id, author, time, title, question }));
let selected = inbox[0].id;
let filter = "all";
const labels = { supported: "Draft ready", unavailable: "Needs review", expired: "Expired policy", offline:"Sync paused",
  revoked: "Revoked", outside: "Needs review", unverified: "Unverified", conflict: "Conflict", ambiguous: "Multiple topics", unknown: "Needs review" };
const states = { approved: "Approved", context: "Context", expired: "Expired", future: "Upcoming" };
const icons = {
  inbox: "M3 14 6 5h12l3 9v5H3z M3 14h6l1 2h4l1-2h6",
  refresh: "M20 4v6h-6 M4 20v-6h6 M20 10a8 8 0 0 0-15-2 M4 14a8 8 0 0 0 15 2",
  layers: "m3 7 9-4 9 4-9 4z M3 12l9 4 9-4 M3 17l9 4 9-4",
  shield: "M12 3 4 6v5q0 6 8 10 8-4 8-10V6z M9 12l2 2 4-4",
  plus: "M5 12h14 M12 5v14",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  down: "M6 9l6 6 6-6",
  copy: "M9 9h11v12H9z M15 6V3H4v12h2",
  check: "m5 12 4 4L19 6",
  edit: "m4 16 12-12 4 4-12 12H4z M13 7l4 4 M13 20h7",
  alert: "M10 5q2-3 4 0l7 13q1 2-2 2H5q-3 0-2-2Z M12 10v3 M12 16v.2",
  Drive: "M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h4",
  Gmail: "M3 5h18v14H3z M3 6l9 7 9-7",
  Slack: "M10 3 6 21 M18 3l-4 18 M4 9h17 M3 15h17",
  Granola: "M3 10v4 M7 6v12 M12 3v18 M17 7v10 M21 10v4",
  back: "M20 12H4m6-6-6 6 6 6"
};
function el(tag, className, value) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (value !== undefined) n.textContent = value;
  return n;
}
function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const path = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  path.setAttribute("d", icons[name]);
  svg.append(path);
  return svg;
}
document.querySelectorAll("[data-symbol]").forEach(node => node.prepend(icon(node.dataset.symbol)));

function badge(result) {
  return el("span", "badge " + result.status, labels[result.reason]);
}
function requestButton(item, result) {
  const button = el("button", "request");
  button.setAttribute("aria-pressed", String(item.id === selected));
  const header = el("span", "row");
  header.append(el("span", "author", item.author), el("span", "time", item.time));
  const meta = el("span", "row");
  meta.append(badge(result), el("span", "id", item.id));
  button.append(header, el("strong", "subject", item.title), meta);
  button.onclick = () => {
    selected = item.id;
    showRequests();
    byId("detail").focus({ preventScroll: true });
    if (window.matchMedia("(max-width: 760px)").matches) byId("detail").scrollIntoView();
  };
  return button;
}

function sourceRow(source, cited = false) {
  const row = el("details", "source");
  row.id = "source-" + source.id;
  const summary = el("summary");
  const mark = el("span", "mark " + source.provider);
  mark.append(icon(source.provider));
  const body = el("span", "source-title");
  body.append(el("strong", "", source.title), el("small", "", source.provider + " · " + source.issued));
  const tag = el("span", "tag " + source.state, cited ? "Cited · " + source.id : states[source.state]);
  summary.append(mark, body, tag, icon("down"));
  const access = source.access === "people" ? "People Ops only" : "Employee";
  const dates = "Effective " + source.issued + " · Expires " + source.expires;
  const info = el("div", "excerpt");
  info.append(el("p", "", source.text), el("small", "", [source.id, access, states[source.state], dates].join(" · ")));
  if (source.matches?.length) {
    info.append(el("small", "matches", "Shared terms · " + source.matches.join(", ")));
  }
  row.append(summary, info);
  return row;
}

function showDetail(item, result) {
  const target = byId("detail");
  const back = el("button", "back", "Back to inbox");
  back.prepend(icon("back"));
  back.onclick = () => {
    const current = document.querySelector(".request[aria-pressed=true]");
    current.focus();
    current.scrollIntoView({ block: "center" });
  };
  const meta = el("div", "metadata");
  meta.append(el("span", "id", item.id), el("span", "", result.team), badge(result));
  const author = el("div", "from");
  author.append(el("strong", "", item.author), el("span", "time", item.time));
  const title = el("h2", "", item.title);
  const quote = el("p", "question", item.question);
  const decision = el("div", "decision " + result.status);
  const heading = el("div", "row");
  const label = el("h3", "", result.draft ? "Suggested reply" : "Route to " + result.team);
  label.prepend(icon(result.draft ? "edit" : "alert"));
  heading.append(label);
  const copy = el("button", "copy", "Copy draft");
  copy.prepend(icon("copy"));
  const text = el("p", "", result.draft || result.explanation);
  decision.append(heading, text);

  if (result.draft) {
    heading.append(copy);
    const ref = el("button", "citation", "View citation · " + result.citations[0]);
    ref.append(icon("arrow"));
    ref.onclick = () => {
      const source = byId("source-" + result.citations[0]);
      source.open = true;
      source.querySelector("summary").focus();
      source.scrollIntoView({ block: "nearest" });
    };
    decision.append(ref);
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(result.draft);
        copy.replaceChildren(icon("check"), "Copied");
        byId("status").textContent = "Draft copied.";
      } catch {
        const range = document.createRange();
        range.selectNodeContents(text);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
        copy.textContent = "Use Ctrl/Cmd+C";
        byId("status").textContent = "Draft selected. Use the copy shortcut.";
      }
    };
  }
  if (item.id === "HR-105") {
    const review = el("a", "policy-link", result.draft ? "View policy decision" : "Open policy review");
    review.href = "#policy";
    review.append(icon("arrow"));
    decision.append(review);
  }
  const evidence = el("div", "evidence");
  const cap = el("h3", "", "Evidence");
  cap.append(el("span", "count", result.evidence.length));
  evidence.append(cap);
  if (result.evidence.length) {
    for (const source of result.evidence) evidence.append(sourceRow(source, result.citations.includes(source.id)));
  } else {
    evidence.append(el("p", "empty", "No matching sources for the selected audience."));
  }
  const trace = el("details", "trace");
  const summary = el("summary", "", "How this was routed");
  summary.append(icon("down"));
  const scope = byId("audience").selectedOptions[0].text;
  const current = result.evidence.filter(s => ["approved", "context"].includes(s.state));
  const approved = current.filter(s => s.state === "approved");
  const claims = new Set(current.map(s => s.claim));
  const count = current.length + " current · " + approved.length + " approved · " + claims.size + " distinct claims";
  trace.append(summary, el("p", "", scope + " access · " + result.team + " · " + result.explanation));
  if (result.evidence.length) trace.append(el("p", "", count));
  trace.append(el("p", "", "Only an approved, effective policy can supply a draft. Conflicting current claims block it."));
  target.replaceChildren(back, meta, title, author, quote, decision, evidence, trace);
}
function showRequests() {
  const results = inbox.map(item => ({ item, result: triage(item.question, byId("audience").value, desk.context()) }));
  const drafts = results.filter(r => r.result.status === "draft").length;
  byId("summary").textContent = results.length + " requests · " + drafts + " drafts ready · " + (results.length - drafts) + " for review";
  const filtered = results.filter(r => filter === "all" || r.result.status === filter);
  if (!filtered.some(r => r.item.id === selected)) selected = filtered[0]?.item.id;
  document.querySelectorAll("[data-filter]").forEach(btn => btn.setAttribute("aria-pressed", String(btn.dataset.filter === filter)));
  byId("requests").replaceChildren(...filtered.map(({ item, result }) => requestButton(item, result)));
  const position = filtered.findIndex(r => r.item.id === selected);
  for (const [direction, step] of [["previous", -1], ["next", 1]]) {
    const button = byId(direction);
    const neighbor = filtered[position + step];
    button.disabled = !neighbor;
    button.onclick = () => {
      selected = neighbor.item.id;
      showRequests();
      byId("status").textContent = "Selected " + neighbor.item.title;
    };
  }
  const current = filtered[position];
  if (!current) {
    byId("detail").replaceChildren(el("p", "empty", "No requests match this filter. Choose All to return to the queue."));
    return;
  }
  showDetail(current.item, current.result);
  const listing = byId("requests");
  const active = listing.querySelector("[aria-pressed=true]");
  // Keep the selected request in view without moving the whole page.
  const box = listing.getBoundingClientRect();
  const row = active.getBoundingClientRect();
  if (row.left < box.left || row.right > box.right) listing.scrollLeft += row.left - box.left - 5;
  if (row.top < box.top || row.bottom > box.bottom) listing.scrollTop += row.top - box.top - 5;
}
function renderPage() {
  if (byId("accessPreview").open) byId("accessPreview").close();
  const library = location.hash === "#library";
  const policy = location.hash === "#policy";
  const sync = location.hash === "#sync";
  byId("sync").hidden = !sync;
  byId("inbox").hidden = library || policy || sync;
  window.SourceDesk.refreshNotice(sync);
  byId("policy").hidden = !policy;
  byId("snapshotNote").textContent = "Fictional records · Snapshot " + byId("snapshot").selectedOptions[0].text;
  byId("library").hidden = !library;
  document.querySelectorAll("nav a").forEach(link => {
    if (link.hash === (library ? "#library" : policy ? "#policy" : sync ? "#sync" : "#inbox")) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  byId("sources").replaceChildren();
  byId("requests").replaceChildren();
  byId("detail").replaceChildren();
  desk.clear();
  if (sync) window.SourceDesk.render(inbox, desk.context(), renderPage, id => {
    selected = id;
    filter = "all";
    location.hash = "inbox";
  });
  else if (policy) desk.render();
  else if (library) {
    const provider = byId("provider").value;
    const sources = visibleSources(byId("audience").value, desk.context()).filter(r => provider === "All sources" || provider === r.provider);
    byId("library-summary").textContent = sources.length + " records visible to this audience";
    byId("sources").replaceChildren(...sources.map(s => sourceRow(s)));
    if (!sources.length) byId("sources").append(el("p", "empty", "No visible records for this source."));
  } else showRequests();
}

document.querySelectorAll("[data-filter]").forEach(btn => {
  btn.onclick = () => { filter = btn.dataset.filter; showRequests(); };
});
byId("audience").onchange = () => {
  filter = "all";
  renderPage();
  byId("status").textContent = "Audience changed. Decisions recalculated.";
};
byId("provider").onchange = renderPage;
byId("snapshot").onchange = renderPage;
byId("viewTicket").onclick = () => {
  selected = "HR-105";
  filter = "all";
  location.hash = "inbox";
};
window.addEventListener("hashchange", () => {
  renderPage();
  window.scrollTo(0, 0);
});
const modal = byId("modal");
const question = byId("question");
byId("create").onclick = () => {
  question.value = "";
  question.setCustomValidity("");
  modal.showModal();
  question.focus();
};
byId("cancel").onclick = () => modal.close();
question.oninput = () => question.setCustomValidity("");
document.querySelectorAll(".suggestions button").forEach(btn => {
  btn.onclick = () => { question.value = btn.textContent; question.oninput(); question.focus(); };
});
byId("new-request").onsubmit = event => {
  event.preventDefault();
  const text = question.value.trim();
  if (!text) {
    question.setCustomValidity("Enter a question.");
    question.reportValidity();
    return;
  }
  selected = "HR-" + (101 + inbox.length);
  inbox.unshift({ id: selected, author: "You", title: "Policy question", question: text, time: "Now" });
  filter = "all";
  modal.close();
  showRequests();
  byId("requests").scrollTop = 0;
  byId("detail").focus({ preventScroll: true });
  byId("detail").scrollIntoView({ block: "start" });
};
const params = new URLSearchParams(location.search);
if (params.get("case") === "launch") {
  selected = "HR-105";
  byId("snapshot").value = "2026-07-01";
}
if (location.protocol === "file:" && params.has("offline")) {
  byId("storyLink").href = "../cutover/replay/index.html?offline#lost/policy";
  byId("roomFooter").href = byId("launchRoom").href = "../cutover/launch/index.html?offline#revoked";
}
const previewAccess = () => window.SourceDesk.openPreview(inbox, desk.context, renderPage);
for (const button of document.querySelectorAll(".previewButton")) button.onclick = previewAccess;
desk.init(inbox.find(item => item.id === "HR-105").question, renderPage);
renderPage();
if (params.get("explore") === "impact") previewAccess();
