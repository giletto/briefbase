// Fictional exports. Approval, access and claims are curated outside message bodies.
(function () {
  "use strict";
  const policy = typeof module !== "undefined" ? require("./policy") : window.BriefbasePolicy;
  const sync = typeof module !== "undefined" ? require("./sync") : window.BriefbaseSync;
  const asOf = policy.dates[0];
  const records = [
    {
      provider: "Drive", id: "D01", topic: "enroll", claim: "21-days",
      access: "employee", issued: "2026-04-01", expires: "2027-04-01", approval: "approved",
      data: { name: "Benefits handbook · §2.1", paragraph: "New hires have 21 calendar days from their start date to enroll in benefits. Submit your selections in the Benefits portal." }
    },
    {
      provider: "Gmail", id: "G01", topic: "enroll", claim: "21-days",
      access: "employee", issued: "2026-05-08", expires: "2026-10-01", approval: "context",
      data: { subject: "Your first three weeks", body: "Remember to complete benefits enrollment in the portal within 21 calendar days of starting." }
    },
    {
      provider: "Slack", id: "S01", topic: "enroll", claim: "30-days",
      access: "employee", issued: "2025-08-15", expires: "2026-04-01", approval: "context",
      data: { channel: "new-starters", thread: "Enrollment FAQ", text: "The benefits enrollment window for new hires is 30 days." }
    },
    {
      provider: "Granola", id: "N01", topic: "enroll", claim: "21-days",
      access: "employee", issued: "2026-04-10", expires: "2026-09-01", approval: "context",
      data: { title: "People team · April briefing", decision: "The welcome email now reflects the 21-day enrollment deadline for new hires." }
    },
    {
      provider: "Drive", id: "D02", topic: "transit", claim: "60-monthly",
      access: "employee", issued: "2026-01-01", expires: "2027-01-01", approval: "approved",
      data: { name: "Travel & commute · §4", paragraph: "The transit pass allowance is $60 per month." }
    },
    {
      provider: "Gmail", id: "G02", topic: "transit", claim: "80-monthly",
      access: "employee", issued: "2026-06-01", expires: "2026-09-01", approval: "approved",
      data: { subject: "People Ops bulletin · June", body: "The monthly allowance for a commuter pass is now $80." }
    },
    {
      provider: "Drive", id: "D03", topic: "payroll", claim: "dual-signoff",
      access: "people", issued: "2026-03-01", expires: "2027-03-01", approval: "approved",
      data: { name: "Payroll operations · exceptions", paragraph: "Late payroll corrections require sign-off from the payroll lead and a controller before the correction batch closes." }
    },
    {
      provider: "Slack", id: "S02", topic: "payroll", claim: "dual-signoff",
      access: "people", issued: "2026-04-06", expires: "2026-10-01", approval: "context",
      data: { channel: "payroll-ops", thread: "Correction cutoff", text: "Log both approvals on a late correction before closing the batch." }
    },
    {
      provider: "Drive", id: "D04", topic: "home", claim: "350-once",
      access: "employee", issued: "2025-04-01", expires: "2026-04-01", approval: "approved",
      data: { name: "Home office setup · FY25", paragraph: "Employees can claim a one-time $350 equipment allowance for a home office." }
    },
    {
      provider: "Granola", id: "N02", topic: "home", claim: "400-once",
      access: "employee", issued: "2026-05-22", expires: "2026-08-01", approval: "context",
      data: { title: "Hybrid working group", decision: "A $400 home office allowance is under discussion. Finance has yet to sign off." }
    },
    {
      provider: "Drive", id: "D05", topic: "home", claim: "400-once",
      access: "employee", issued: "2026-07-01", expires: "2027-07-01", approval: "approved",
      data: { name: "Home office setup · FY26", paragraph: "From July, the one-time home office allowance increases to $400." }
    },
    {
      provider: "Drive", id: "D06", topic: "leave", claim: "5-days",
      access: "employee", issued: "2026-01-01", expires: "2027-01-01", approval: "approved",
      data: { name: "Leave handbook · §3.2", paragraph: "You may carry over up to five vacation days. Use the balance by March 31 of the next year." }
    },
    {
      provider: "Slack", id: "S03", topic: "leave", claim: "5-days",
      access: "employee", issued: "2026-02-13", expires: "2026-12-01", approval: "context",
      data: { channel: "people-help", thread: "Rollover", text: "A maximum of five days of unused annual leave can roll into next year." }
    },
    {
      provider: "Granola", id: "N03", topic: "relocation", claim: "pending",
      access: "employee", issued: "2026-06-02", expires: "2026-08-01", approval: "context",
      data: { title: "Hiring retrospective", decision: "The team discussed introducing relocation assistance for new starters. No budget is approved." }
    }
  ];

  // Four narrow adapters for local fixture shapes, not provider API schemas.
  const adapters = {
    Drive: d => [d.name, d.paragraph],
    Gmail: d => [d.subject, d.body],
    Slack: d => ["#" + d.channel + " · " + d.thread, d.text],
    Granola: d => [d.title, d.decision]
  };

  function visibleSources(audience, context) {
    if (!["employee", "people"].includes(audience)) throw new TypeError("Unknown audience");
    const visible = records.filter(r => r.access === "employee" || (r.access === "people" && audience === "people"))
      .map(({ data, ...r }) => {
        const [title, text] = adapters[r.provider](data);
        return { ...r, title, text };
      });
    return sync.scope(context?.sourceEvents, audience).filter(policy.apply(visible, context));
  }

  const api = { asOf, visibleSources };
  if (typeof module !== "undefined") module.exports = api;
  else window.BriefbaseSources = api;
})();
