"use strict";
const { triage } = require("../src/triage");

// Explicit labels, including expected abstentions. Each row counts once.
// The two paraphrases at the end probe gaps in our controlled vocabulary.
const cases = [
  ["How do new hires register for benefits?", "Benefits", "D01"],
  ["I need the health insurance enrollment deadline.", "Benefits", "D01"],
  ["When can a new hire sign up for medical benefits?", "Benefits", "D01"],
  ["What is the annual leave carry-over limit?", "People Ops", "D06"],
  ["Does unused PTO roll over?", "People Ops", "D06"],
  ["Can vacation days carry forward?", "People Ops", "D06"],
  ["Who handles late payroll corrections?", "Payroll", "D03", "people"],
  ["What approval is needed for a payroll adjustment?", "Payroll", "D03", "people"],
  ["Who handles late payroll corrections?", "Payroll", null],
  ["How much is the monthly transit allowance?", "Benefits", null],
  ["Can I expense a train pass?", "Benefits", null],
  ["What is the WFH stipend?", "Workplace", null],
  ["When is the next home office reimbursement?", "Workplace", null],
  ["Are moving expenses reimbursed?", "People Ops", null],
  ["What gym membership subsidy do I get?", "People Ops", null],
  ["How do I enroll my spouse in benefits?", "Benefits", null],
  ["Do vacation days roll over and is relocation covered?", "People Ops", null],
  ["Where is the payroll calendar?", "People Ops", null],
  ["Can I take my remaining holiday balance into next year?", "People Ops", "D06"],
  ["Who clears a late amendment to a payslip?", "Payroll", "D03", "people"]
];

function evaluate() {
  let routed = 0, retrieved = 0, drafted = 0, correct = 0, abstained = 0, answerable = 0;
  const misses = [];
  for (const [question, team, expected, audience] of cases) {
    const result = triage(question, audience);
    const citation = result.citations[0] || null;
    if (team === result.team) routed++;
    if (expected) {
      answerable++;
      if (result.evidence[0]?.id === expected) retrieved++;
    } else if (!citation) abstained++;
    if (citation) {
      drafted++;
      if (citation === expected && result.draft === result.evidence[0]?.text) correct++;
    }
    if (team !== result.team || expected !== citation) {
      misses.push({ question, team, expected, routedTo: result.team, citation });
    }
  }
  return {
    routing: [routed, cases.length],
    top1Retrieval: [retrieved, answerable],
    draftPrecision: [correct, drafted],
    safeAbstention: [abstained, cases.length - answerable],
    misses
  };
}
if (require.main === module) console.log(JSON.stringify(evaluate(), null, 2));
module.exports = evaluate;
