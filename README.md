# Briefbase

**[Open the support inbox](https://giletto.github.io/briefbase/)** · [Preview a permission change](https://giletto.github.io/briefbase/?explore=impact) · [Run the MCP server](docs/operations.md#connect-an-mcp-client) · [Inspect the evaluation](examples/evaluate.js)

A new hire asks when benefits enrollment closes. The handbook says 21 days. An old Slack thread says 30. Briefbase checks who can see each source, which policy is effective and whether the current evidence agrees. It either prepares a cited draft or routes the request for human review.

[![A handbook restriction would hold one of two drafts and hide one record from each of four sources](docs/access-preview.png)](https://giletto.github.io/briefbase/?explore=impact)

**[Preview access](https://giletto.github.io/briefbase/?explore=impact)** in the fictional six-request queue. Restricting the enrollment handbook would hold one of the two employee drafts. Pausing Drive would hold both. Compare the four source counts, then choose **Apply to demo** to recheck the inbox or **Cancel** to keep the original state. [Tests](test/impact.test.js) cover both audiences, three dates and every combination of source controls.

[Support inbox](docs/preview.png) · [Replacement policy and approvals](docs/review.png) · [Mobile view](docs/mobile.png) · [Watch the access change at 0:55](https://giletto.github.io/cutover/replay/watch.html?chapter=briefbase)

## Try three decisions

1. **Benefits enrollment** — Open **View citation · D01** to compare the draft with its source. Expand the expired Slack thread to see why the old deadline was excluded.
2. **Commuter allowance** — Two current, approved records disagree. Open both and inspect **How this was routed**. A newer date alone cannot settle a conflicting entitlement.
3. **Payroll corrections** — Start with **Employee**, then select **People Ops**. Only the second audience sees the internal approval procedure. Switch back to remove the restricted evidence.

Use **New request** to test another question, or **Source library** to inspect the underlying fixtures. Everything in the web demo runs locally. Reload to clear your changes.

## Resolve the commuter dispute

1. Open **Policy review → Try People Ops**. Compare the $60 handbook and $80 bulletin. Submit a replacement using the default July start date.
2. Verify the terms as a different reviewer and approve. The June inbox still withholds the draft. Change **Snapshot** to **1 Jul 2026** and open the commuter request. It now quotes a single replacement policy.
3. Choose **1 Oct 2026** to check expiry. Return to July and revoke the approval. The earlier documents stay retired. Export the decision log to inspect each step.

The [review workflow](src/policy.js) runs in the browser and through a [SQLite operator CLI](docs/operations.md#resolve-a-commuter-policy). A read-only MCP connection rechecks that ledger on every lookup, including after revocation.

## Retire a reply when its evidence changes

1. In [Source checks](https://giletto.github.io/briefbase/#sync), restrict the enrollment handbook while viewing the employee audience. Briefbase checks all six requests again. One draft goes on hold. Open it to see what the employee can still view.
2. Check **Source library**. Removing the handbook also removes the related Slack, Gmail and Granola summaries from employee results. Switch audiences to see how the decision changes.
3. Pause Drive sync. Dependent drafts disappear for both audiences. Resume sync and check that the handbook restriction still applies. **Export impact report** includes queue positions and routing outcomes without prompts, employee names or source text.

[See the restriction in the app](docs/source-checks.png) · [Run the same check in SQLite](docs/operations.md#process-source-events) · [Reproduce an MCP session](examples/check-client.mjs)

The [July launch rehearsal](https://giletto.github.io/cutover/launch/#access) connects these rules to a payroll check and an approved meeting recap. A lost citation retires the whole launch packet. [Review the July dispute here](https://giletto.github.io/briefbase/?case=launch#policy) in a separate session.

## Run the automated queue

Node.js 22.13 or newer. No dependency installation, API keys or build step. The browser works by opening [index.html](index.html) directly.

```sh
npm test
npm run evaluate
node src/inbox.js < examples/requests.jsonl | node src/report.js
```

The [input batch](examples/requests.jsonl) contains seven deliveries, including a retry. The inbox processor validates the batch, removes exact retries, applies the same decision logic as the browser and produces one JSON record per request. The final step reduces those results to a workload summary.

| Employee queue | Drafts | Review |
| --- | ---: | ---: |
| Benefits | 1 | 1 |
| Payroll | 0 | 1 |
| Workplace | 0 | 1 |
| People Ops | 1 | 1 |
| **Total** | **2** | **4** |

[GitHub Actions](.github/workflows/ci.yml) runs the tests, evaluation and queue on pushes, pull requests and manual dispatch. The job summary includes team totals and the effect of a simulated handbook restriction. The automation verifies that exactly one draft is held across the six requests. To inspect the individual decisions locally, run `npm run demo`.

## How it works

```mermaid
flowchart LR
  A[Browser · Batch · MCP] --> B[Match a supported intent]
  S[Local source adapters] --> C[Filter by audience]
  C --> D[Rank eligible evidence]
  B --> D
  D --> E{Approved and current?}
  E -->|No| H[Review queue]
  E -->|Yes| F{Current claims agree?}
  F -->|No| H
  F -->|Yes| G[Cited draft for review]
```

- [Four source adapters](src/records.js) normalize fictional Drive, Gmail, Slack and Granola records. Curated metadata supplies the topic, approval, audience, effective dates and claim identifier.
- The [policy ledger](src/policy-store.js) checks each decision against the last revision, the selected operator and the source IDs. A missing configured ledger prevents a result.
- The [source ledger](src/sync-store.js) accepts ordered changes, rejects conflicting retries and rechecks the current scope before export. The [event rules](src/sync.js) define the links between a primary record and its summaries.
- The [decision engine](src/triage.js) orders visible evidence by status, word overlap and recency. A draft quotes the selected policy verbatim. No language model runs in the browser.
- A [read-only Model Context Protocol server](src/server.js) lets a compatible AI client call the same engine over stdio. The launching process selects the audience. The tool cannot change it or send a message.
- The [operations guide](docs/operations.md) covers input contracts, failure recovery, validation, and the limitations of the public demo.

## What was tested

The [automated tests](test/) cover conflicting retries, withheld records, expired and future policies, reporting, malformed input, out-of-scope questions, the approval lifecycle and a live subprocess session with the MCP server through withdrawal and loss of the ledger. [Source tests](test/sync.test.js) cover missing events, a restored older database, permission changes during batch processing and an outage that starts after approval. A separate [20-question regression set](examples/evaluate.js) produced the following local results.

| Check | Result |
| --- | ---: |
| Correctly routed requests | 20 / 20 |
| Expected policy ranked first on answerable questions | 10 / 10 |
| Drafts with the expected citation and exact source text | 10 / 10 |
| Review cases where the engine withheld a draft | 10 / 10 |

These are hand-authored development cases used to tune a narrow English vocabulary. They measure regression behavior on the included examples. Unseen questions and real-world accuracy remain unmeasured.

### Browser checks

The [browser scenarios](browser/scenarios.cjs) use Playwright Core with installed Chrome and axe-core. They exercise role switches, citations, policy decisions, date changes, accessibility rules and responsive layouts.

CI runs the offline workflow. The live check targets the public Pages URL. Run either check locally after installing the test packages.

```sh
npm ci --prefix browser --ignore-scripts
npm --prefix browser run check
npm --prefix browser run check:live
```

## Scope

All names, source excerpts and policy amounts are fictional. The default snapshot is 15 June 2026. The policy exercise also offers 1 July and 1 October. There are no live provider connections, account changes or outbound messages. The static site ships every example record and lets visitors switch audiences. **Never put confidential information in the public fixtures.** Real deployments would need authenticated server-side authorization, policy owners, retention rules and independent evaluation.
