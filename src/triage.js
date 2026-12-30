(function () {
  "use strict";
  const records = typeof module !== "undefined" ? require("./records") : window.BriefbaseSources;

  // A match must resolve to one supported intent before any evidence can be quoted.
  const intents = [
    { topic: "enroll", team: "Benefits", match: /\b(enrol\w*|sign up|registration|register)\b/, scope: /\b(benefits?|health|medical|insurance|new hires?)\b/ },
    { topic: "transit", team: "Benefits", match: /\b(commut\w*|transit|train pass|bus pass)\b/ },
    { topic: "payroll", team: "Payroll", match: /\b(correct|corrections?|adjustments?|exceptions?|amendments?)\b/, scope: /\b(payroll|paycheck|payslip|pay)\b/ },
    { topic: "home", team: "Workplace", match: /\b(home office|remote work|wfh|desk setup)\b/ },
    { topic: "leave", team: "People Ops", match: /\b(carry ?over|roll ?over|roll into|carry forward|unused|roll forward|remaining (vacation|holiday|leave) balance into next year)\b/, scope: /\b(pto|vacation|leave|days?|holiday)\b/ },
    { topic: "relocation", team: "People Ops", match: /\b(relocat\w*|moving expenses)\b/ }
  ];

  // Do not give a new-hire window for a dependent, waiver, or special enrollment case.
  const exclusion = /\b(dependent\w*|spouse|child|marriage|special|qualifying|waiver|open enrollment|life event|premium\w*)\b/;

  function tokens(text) {
    return [...new Set(text.toLowerCase().match(/[a-z0-9]{3,}/g) || [])];
  }

  // Order sources within the eligible topic by state, lexical overlap, then recency.
  function rank(sources, question) {
    const words = tokens(question);
    const priority = { approved: 0, context: 1, expired: 2, future: 3 };
    return sources.map(source => {
      const terms = tokens(source.title + " " + source.text);
      return { ...source, matches: words.filter(word => terms.includes(word)) };
    }).sort((a, b) => priority[a.state] - priority[b.state]
      || b.matches.length - a.matches.length || b.issued.localeCompare(a.issued)
      || a.id.localeCompare(b.id));
  }

  const reasons = {
    unknown: "No supported policy matched. Request clarification before offering guidance.",
    ambiguous: "This request covers multiple policies. Split it into separate questions.",
    unavailable: "No evidence is available for this audience. Ask the assigned team for help.",
    expired: "The last approved policy has expired. Confirm a replacement before replying.",
    unverified: "No approved policy is in effect. Ask the policy owner for confirmation.",
    conflict: "Current sources disagree. Ask the policy owner to reconcile the figures.",
    supported: "An active policy supports this draft. Check the wording before sharing."
  };

  function triage(question, audience = "employee") {
    if (typeof question !== "string" || question.length > 500 || !question.trim()) {
      throw new TypeError("Provide a question of 1–500 characters.");
    }
    const sources = records.visibleSources(audience);
    const normalized = question.toLowerCase().replace(/[^a-z0-9]+/g, " ");
    const hits = intents.filter(i => i.match.test(normalized) && (!i.scope || i.scope.test(normalized)));
    const base = { asOf: records.asOf, audience, team: hits.length === 1 ? hits[0].team : "People Ops" };
    const decision = (reason, evidence = [], citations = []) => ({
      ...base, status: citations.length ? "draft" : "escalate", reason, explanation: reasons[reason],
      draft: citations.length ? evidence[0].text : null, citations, evidence
    });
    if (!hits.length || exclusion.test(normalized)) return decision("unknown");
    if (hits.length > 1) return decision("ambiguous");
    const evidence = rank(sources.filter(s => s.topic === hits[0].topic), question);
    if (!evidence.length) return decision("unavailable");
    const active = evidence.filter(s => s.state === "approved" || s.state === "context");
    const approved = active.filter(s => s.state === "approved");
    if (!approved.length) {
      const expired = evidence.some(s => s.approval === "approved" && s.state === "expired");
      return decision(expired ? "expired" : "unverified", evidence);
    }
    if (new Set(active.map(s => s.claim)).size > 1) return decision("conflict", evidence);
    return decision("supported", evidence, [approved[0].id]);
  }

  const api = { triage, ...records };
  if (typeof module !== "undefined") module.exports = api;
  else window.Briefbase = api;
})();
