(function () {
  "use strict";
  const records = typeof module !== "undefined" ? require("./records") : window.BriefbaseSources;

  const policy = typeof module !== "undefined" ? require("./policy") : window.BriefbasePolicy;

  const sync = typeof module !== "undefined" ? require("./sync") : window.BriefbaseSync;

  // A match must resolve to one supported intent before any evidence can be quoted.
  const intents = [
    { topic: "enroll", team: "Benefits", match: /\b(enrol\w*|sign up|registration|register)\b/, scope: /\b(benefits?|health|medical|insurance|new hires?)\b/ },
    { topic: "transit", team: "Benefits", match: /\b(commut\w*|transit|train pass|bus pass)\b/ },
    { topic: "payroll", team: "Payroll", match: /\b(correct|corrections?|adjustments?|exceptions?|amendments?)\b/, scope: /\b(payroll|paycheck|payslip|pay)\b/ },
    { topic: "home", team: "Workplace", match: /\b(home office|remote work|wfh|desk setup)\b/ },
    { topic: "leave", team: "People Ops", match: /\b(carry ?over|roll ?over|roll into|carry forward|unused|roll forward|remaining (vacation|holiday|leave) balance into next year)\b/, scope: /\b(pto|vacation|leave|days?|holiday)\b/ },
    { topic: "relocation", team: "People Ops", match: /\b(relocat\w*|moving expenses)\b/ }
  ];

  // Topic routing is deliberately broader than the scope of an answer.
  // A matching topic alone cannot justify a particular employee's eligibility.
  const exclusion = /\b(dependent\w*|spouse|child\w*|marriage|special|qualifying|waiver|open enrol\w*|life event|premium\w*|contractor\w*|freelanc\w*|interns?|temps?|part time|non employee|exceptions to|outside|international|eligible|eligibility|retroactive|tax\w*|taxes|deduct\w*|payout\w*|pay out|cash\w*|sick\w*|bereavement|parental|maternity|paternity|denied|appeal|refund\w*|resign\w*|terminat\w*|pet\w*|dogs?|cats?)\b/;
  const supported = {
    enroll: q => !/\b(amount|cost\w*|fees?|price\w*|how much|coverage|dental|vision|cancel\w*|change\w*|opt out|retir\w*|end\w*|renew\w*|miss\w*|late|after|documents?|proof|forms?)\b/.test(q)
      && /\b(new hires?|new starters?|start\w*|when|how long|how many days|deadline|window|within|how do i|how to|where|days?)\b/.test(q),
    leave: q => /\b(pto|vacation|holiday|annual leave|leave balance)\b/.test(q)
      && !/\b(accru\w*|earn\w*|donate\w*|borrow\w*|unpaid|negative|sell\w*|buy\w*|more than|hours?|request\w*|approve\w*)\b/.test(q),
    payroll: q => (/^payroll corrections?$/.test(q.trim()) || /\b(who|sign\w*|approv\w*|authoriz\w*|permission\w*|clear\w*)\b/.test(q))
      && !/\b(amount|cost\w*|forms?|deduct\w*|bank|fee\w*|data|address|deadline|send|lodge|raise|file|submit)\b/.test(q),
    transit: q => /\b(amount|how much|allowance|monthly|limit|stipend|pass be)\b/.test(q)
      && !/\b(mileage|park\w*|expense\w*|claim\w*|receipts?|car|fuel|bike|bicycle|taxi|rideshare|flight\w*|apply)\b/.test(q),
    home: q => /\b(amount|how much|stipend|allowance|limit|budget)\b/.test(q)
      && !/\b(internet|utilities|rent|mortgage|electricity|chair|receipts?|apply|form\w*)\b/.test(q)
  };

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
    offline: "The primary source is out of sync. Hold this draft until a fresh copy is available.",
    expired: "The last approved policy has expired. Confirm a replacement before replying.",
    unverified: "No approved policy is in effect. Ask the policy owner for confirmation.",
    conflict: "The commuter sources disagree. Ask the policy owner to reconcile the figures.",
    revoked: "The approved replacement was withdrawn. Do not reuse either earlier policy.",
    outside: "The available policy cannot answer this specific question. Ask the assigned team.",
    supported: "An active policy supports this draft. Check the wording before sharing."
  };

  function triage(question, audience = "employee", context = {}) {
    if (typeof question !== "string" || question.length > 500 || !question.trim()) {
      throw new TypeError("Provide a question of 1–500 characters.");
    }
    const sources = records.visibleSources(audience, context);
    const normalized = question.toLowerCase().replace(/[^a-z0-9]+/g, " ");
    const hits = intents.filter(i => i.match.test(normalized) && (!i.scope || i.scope.test(normalized)));
    const base = { asOf: context.asOf ?? records.asOf, audience, team: hits.length === 1 ? hits[0].team : "People Ops" };
    const decision = (reason, evidence = [], citations = []) => ({
      ...base, status: citations.length ? "draft" : "escalate", reason, explanation: reasons[reason],
      draft: citations.length ? evidence[0].text : null, citations, evidence
    });
    if (!hits.length || exclusion.test(normalized)) return decision("unknown");
    if (hits.length > 1) return decision("ambiguous");
    const topic = hits[0].topic;
    const blocked = sync.scope(context.sourceEvents, audience).blocked(topic);
    if (blocked) return decision(blocked);
    const evidence = rank(sources.filter(s => s.topic === topic), question);
    if (topic === "transit") {
      const { status } = policy.read(context.events, context.asOf);
      if (status !== "active") return decision(status, evidence);
    }
    if (!evidence.length) return decision("unavailable");
    const active = evidence.filter(s => s.state === "approved" || s.state === "context");
    const approved = active.filter(s => s.state === "approved");
    if (!approved.length) {
      const expired = evidence.some(s => s.approval === "approved" && s.state === "expired");
      return decision(expired ? "expired" : "unverified", evidence);
    }
    if (new Set(active.map(s => s.claim)).size > 1) return decision("conflict", evidence);
    if (!supported[topic]?.(normalized)) return decision("outside");
    return decision("supported", evidence, [approved[0].id]);
  }

  // Re-evaluate both sides under one audience and one policy snapshot.
  // A comparison never needs the IDs, questions or excerpts in its output.
  function impact(inbox, audience, context) {
    const events = context.sourceEvents;
    if (!Array.isArray(events) || !events.length || !inbox.length)
      throw Error("A source change and a nonempty queue are required.");
    const check = sourceEvents => inbox.map(item => ({
      id:item.id, result:triage(item.question, audience, {...context,sourceEvents})
    }));
    const report = sync.compare(check(events.slice(0,-1)), check(events));
    return {seq:events.length, asOf:context.asOf ?? records.asOf, audience, ...report};
  }

  const api = { triage, impact, ...records };
  if (typeof module !== "undefined") module.exports = api;
  else window.Briefbase = api;
})();
