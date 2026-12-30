# Briefbase

**[Open the support inbox](https://giletto.github.io/briefbase/)** · [See the triage workflow](.github/workflows/ci.yml) · [Run the MCP server](docs/operations.md#connect-an-mcp-client) · [Inspect the evaluation](examples/evaluate.js)

A new hire asks when benefits enrollment closes. The handbook says 21 days. An old Slack thread says 30. Briefbase checks who can see each source, which policy is effective and whether the current evidence agrees. It either prepares a cited draft or routes the request for human review.

![Briefbase workspace](docs/preview.png)

## Try three decisions

1. **Benefits enrollment** — Open **View citation · D01** to compare the draft with its source. Expand the expired Slack thread to see why the old deadline was excluded.
2. **Commuter allowance** — Two current, approved records disagree. Open both and inspect **How this was routed**. A newer date alone cannot settle a conflicting entitlement.
3. **Payroll corrections** — Start with **Employee**, then select **People Ops**. Only the second audience sees the internal approval procedure. Switch back to remove the restricted evidence.

Use **New request** to test another question, or **Source library** to inspect the underlying fixtures. Everything in the web demo runs locally. Reload to clear your changes.

## Run the automated queue

Node.js 22 or newer. No dependency installation, API keys or build step. The browser works by opening [index.html](index.html) directly.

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

[GitHub Actions](.github/workflows/ci.yml) runs the tests, evaluation and queue on pushes, pull requests and manual dispatch. The job summary includes team totals only. To inspect the individual decisions locally, run `npm run demo`.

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
- The [decision engine](src/triage.js) orders visible evidence by status, word overlap and recency. A draft quotes the selected policy verbatim. No language model runs in the browser.
- A [read-only Model Context Protocol server](src/server.js) lets a compatible AI client call the same engine over stdio. The launching process selects the audience. The tool cannot change it or send a message.
- The [operations guide](docs/operations.md) covers input contracts, failure recovery, validation, and the limitations of the public demo.

## What was tested

The [27 automated tests](test/) cover conflicting retries, withheld records, expired and future policies, reporting, malformed input, and an actual subprocess handshake with the MCP server. A separate [20-question regression set](examples/evaluate.js) produced the following local results.

| Check | Result |
| --- | ---: |
| Correctly routed requests | 20 / 20 |
| Expected policy ranked first on answerable questions | 10 / 10 |
| Drafts with the expected citation and exact source text | 10 / 10 |
| Review cases where the engine withheld a draft | 10 / 10 |

These are hand-authored development cases used to tune a narrow English vocabulary. They measure regression behavior on the included examples. Unseen questions and real-world accuracy remain unmeasured.

## Scope

All names, source excerpts and policy amounts are fictional. The snapshot is fixed at 15 June 2026. There are no live provider connections, account changes or outbound messages. The static site ships every example record and lets visitors switch audiences. **Never put confidential information in the public fixtures.** Real deployments would need authenticated server-side authorization, policy owners, retention rules and independent evaluation.
