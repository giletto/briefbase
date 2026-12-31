(function () {
  "use strict";
  const sync = typeof module !== "undefined" ? require("./sync") : window.BriefbaseSync;
  const rules = typeof module !== "undefined" ? require("./triage") : window.Briefbase;

  function nextEvent(events, target) {
    if (typeof target !== "string" || !Object.hasOwn(sync.controls, target))
      throw Error("Choose a source control.");
    const off = sync.state(events)[target];
    const change = target === "Drive" ? (off ? "resume" : "pause") : off ? "restore" : "restrict";
    return { seq: events.length + 1, target, change };
  }

  // Project only routing outcomes and source counts. Both sides use the same
  // audience, date and policy history. No questions or excerpts leave scope.
  function preview(inbox, audience, context, target) {
    const command = nextEvent(context.sourceEvents, target);
    const projected = { ...context, sourceEvents: sync.append(context.sourceEvents, command) };
    const compare = rules.impact(inbox, audience, projected);
    const before = rules.visibleSources(audience, context);
    const after = rules.visibleSources(audience, projected);
    const count = (list, name) => list.filter((item) => item.provider === name).length;
    const providers = ["Drive", "Gmail", "Slack", "Granola"].map((name) => ({
      name,
      before: count(before, name),
      after: count(after, name),
    }));
    const ready = compare.rows.filter((row) => row.route === "draft").length;
    return {
      command,
      providers,
      ...compare,
      ready,
      prior: ready + compare.counts.held - compare.counts.restored,
    };
  }
  const api = { nextEvent, preview };
  if (typeof module !== "undefined") module.exports = api;
  else window.AccessPreview = api;
})();
