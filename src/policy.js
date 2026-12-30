(function () {
  "use strict";
  // This exercise resolves one specific disagreement between two fictional
  // policies. Only the two documented amounts can be proposed.
  const sources = ["D02", "G02"];
  const people = {
    ari: { name: "Ari Chen", roles: ["owner"] },
    dana: { name: "Dana Park", roles: ["reviewer"] },
    casey: { name: "Casey Reid", roles: ["owner", "reviewer"] },
  };
  const reasons = { evidence: "Evidence needs review", budget: "Budget requires confirmation" };
  const dates = ["2026-06-15", "2026-07-01", "2026-10-01"];
  const expires = dates[2];

  function fields(input, keys) {
    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      Object.keys(input).length !== keys.length ||
      !keys.every((k) => Object.hasOwn(input, k))
    ) {
      throw Error("Check the policy command fields.");
    }
  }

  function transition(prior, command, index) {
    const common = ["type", "actor", "expected"];
    const kind = command?.type;
    if (!["propose", "approve", "reject", "revoke"].includes(kind)) throw Error("Unknown policy step.");
    const extra =
      kind === "propose"
        ? ["amount", "effective", "supersedes"]
        : kind === "approve"
          ? ["confirmed"]
          : ["reason"];
    fields(command, common.concat(extra));
    const { actor, expected } = command;
    if (expected !== index) throw Error("Stale policy revision. Refresh the history.");
    const role = kind === "propose" ? "owner" : "reviewer";
    if (typeof actor !== "string" || !Object.hasOwn(people, actor) || !people[actor].roles.includes(role)) {
      throw Error("Choose an authorized " + role + ".");
    }
    if (kind === "propose") {
      if (prior && !["rejected", "revoked"].includes(prior.state))
        throw Error("A proposal is already open or approved.");
      const { amount, effective, supersedes } = command;
      if (![60, 80].includes(amount) || !dates.slice(0, 2).includes(effective)) {
        throw Error("Choose a documented amount and effective date.");
      }
      if (
        !Array.isArray(supersedes) ||
        supersedes.length !== sources.length ||
        !sources.every((id) => supersedes.includes(id))
      )
        throw Error("Review both conflicting sources.");
      return {
        id: "P" + String(index + 1).padStart(2, "0"),
        state: "pending",
        owner: actor,
        amount,
        effective,
        expires,
      };
    }
    if (prior?.state !== (kind === "revoke" ? "approved" : "pending")) {
      throw Error("The policy is not in the required state.");
    }
    if (prior.owner === actor) throw Error("Choose a reviewer other than the policy owner.");
    if (kind === "approve") {
      if (command.confirmed !== true) throw Error("Confirm the amount, dates and source replacements.");
      return { ...prior, state: "approved", reviewer: actor };
    }
    if (typeof command.reason !== "string" || !Object.hasOwn(reasons, command.reason)) {
      throw Error("Choose a reason for this decision.");
    }
    return {
      ...prior,
      state: kind === "reject" ? "rejected" : "revoked",
      decidedBy: actor,
      reason: command.reason,
    };
  }

  // The same rules validate new submissions and every event read from disk.
  // A revocation is a stop: the superseded material must not reappear after
  // a replacement is proposed, rejected, or expires.
  function read(events = [], date = dates[0]) {
    if (!dates.includes(date)) throw Error("Choose a supported policy snapshot.");
    if (!Array.isArray(events) || events.length > 100) throw Error("Invalid policy history.");
    let current = null;
    let previousRevocation = false;
    const history = [];
    for (const [index, event] of events.entries()) {
      fields(event, ["at", "command"]);
      if (
        typeof event.at !== "string" ||
        !Number.isFinite(Date.parse(event.at)) ||
        event.at !== new Date(event.at).toISOString()
      )
        throw Error("Invalid decision time.");
      current = transition(current, event.command, index);
      if (current.state === "revoked") previousRevocation = true;
      history.push({
        step: index + 1,
        id: current.id,
        actor: event.command.actor,
        state: current.state,
        amount: current.amount,
        effective: current.effective,
        expires,
        at: event.at,
        reason: current.reason,
      });
    }
    let status = previousRevocation ? "revoked" : "conflict";
    if (current?.state === "approved") {
      if (date >= expires) status = "expired";
      else if (date >= current.effective) status = "active";
    }
    return { date, current, status, history, revision: events.length };
  }

  function append(events, command, at = new Date().toISOString()) {
    const result = [...events, { at, command: structuredClone(command) }];
    read(result);
    return result;
  }

  // Apply only after audience filtering. Never expose a pending suggestion,
  // review history, or the text of withdrawn records to the lookup tool.
  function apply(visible, context) {
    const { date, current, status } = read(context?.events, context?.asOf);
    const scoped = visible.map((source) => {
      const state = source.issued > date ? "future" : source.expires <= date ? "expired" : source.approval;
      return { ...source, state };
    });
    if (status === "conflict") return scoped;
    const other = scoped.filter((s) => !sources.includes(s.id));
    if (status === "active") {
      other.push({
        id: current.id,
        provider: "Drive",
        topic: "transit",
        access: "employee",
        issued: current.effective,
        expires,
        state: "approved",
        approval: "approved",
        title: "Commuter allowance · " + current.id,
        claim: current.amount + "-monthly",
        text: "The monthly transit pass allowance is $" + current.amount + ".",
      });
    }
    return other;
  }

  const api = { append, read, apply, people, reasons, dates };
  if (typeof module !== "undefined") module.exports = api;
  else window.BriefbasePolicy = api;
})();
