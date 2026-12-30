# Operating Briefbase

[Back to the demo guide](../README.md)

## Process a batch

Use Node.js 22.13+ from the repository root. Feed one JSON object per line to the CLI.

```sh
node src/inbox.js < examples/requests.jsonl
node src/inbox.js --people < examples/requests.jsonl
```

The first command targets the employee audience. The second simulates an internal People Ops queue. A request has exactly two fields.

```json
{"id":"CASE-14","question":"How long do I have to enroll in benefits?"}
```

- `id` accepts 1–64 ASCII letters, digits, dots, underscores or hyphens.
- `question` accepts 1–500 JavaScript string units with at least one non-whitespace character.
- A batch accepts up to 1,000 nonempty rows, including retries. A line is capped at 65,536 JavaScript string units. Keep one object on each line.
- The processor holds a validated batch in memory and emits results in first-seen order. Repeated IDs with identical question text produce one result. A reused ID with different text rejects the whole batch before any result is written. Correct the source, then rerun.
- De-duplication is limited to one invocation. The request processor does not persist request IDs. The operator ledger stores only policy decisions. Treat output as a new snapshot and use the request ID to reconcile it downstream. For durable files, write to a temporary file and promote only after successful exit. Use pipeline failure propagation when chaining commands.
- Deduplicated records include the ID, snapshot date, audience, destination team, status, reason, explanation, draft, citations and visible evidence. The original question is omitted. Matched terms and extracts may still be present. Restrict detailed results to their intended audience.

Pipe employee decisions into `node src/report.js` for a summary. It accepts only the fixed team names, a single supported snapshot date, employee scope and known statuses. It rejects an empty stream. The report expects the upstream inbox processor to have removed repeated IDs.

## Understand a decision

The [source fixtures](../src/records.js) use hand-authored access and approval metadata, separate from the document bodies. The role check runs before ranking. The snapshot includes a record from its effective date up to, but excluding, its expiry date. The source library may show old or upcoming records so the reviewer can investigate.

The [engine](../src/triage.js) recognizes six topic families. It checks for intent and, where needed, a second scope term. It filters to the matched topic and ranks visible records by status, distinct shared terms, newest issue date, then ID. Word overlap orders results. It cannot authorize a claim.

| Reason | Reviewer action |
| --- | --- |
| `supported` | Compare the exact quote to its citation and confirm the question fits the policy. |
| `unknown` | Clarify the request, especially exceptions such as dependent enrollment. |
| `ambiguous` | Split the request into one question per topic. |
| `unavailable` | Ask the assigned team for audience-appropriate guidance. |
| `outside` | Ask the team to check the specific request. The topic matched, but the policy has narrower coverage. |
| `revoked` | Keep the reply on hold until a new replacement is approved. |
| `expired` | Check for a replacement in effect on the snapshot date. |
| `unverified` | Obtain an approved policy before offering guidance. |
| `conflict` | Reconcile competing claims with the policy owner. |

A single current approved source is sufficient when all current claim identifiers agree. Context can block a draft but cannot supply one. Claim identifiers are curated by the fixture author. There is no automated detection of contradictory prose. The draft is an extract for human review. No action is sent to any ticketing platform.

## Resolve a commuter policy

The exercise begins with conflicting sources D02 and G02. The People Ops view can propose either documented amount, starting on 15 June or 1 July 2026. A separate reviewer confirms the replacement of both records. The last covered day is 30 September. Earlier records stay retired on expiry or revocation. Returning a proposal to the owner does not authorize any draft.

Use a fresh, dedicated `policy.sqlite` in the project directory. The optional SQLite path uses Node's built-in database support. Node may print an experimental warning on stderr.

```sh
printf '%s\n' '{"type":"propose","actor":"ari","expected":0,"amount":80,"effective":"2026-07-01","supersedes":["D02","G02"]}' |
  node src/manage.js policy.sqlite
printf '%s\n' '{"type":"approve","actor":"dana","expected":1,"confirmed":true}' |
  node src/manage.js policy.sqlite
node src/manage.js policy.sqlite --show
node src/inbox.js --policy-db policy.sqlite --as-of 2026-07-01 < examples/requests.jsonl | node src/report.js
```

The July example enables both the commuter policy and the new home office allowance. The employee batch has four drafts and two escalations. Return to `--as-of 2026-06-15` to check the conflict, or use `--as-of 2026-10-01` for expiry. Command history is cumulative, with a default June preview. The selected date simulates policy effect. It does not rewind the audit log. A revocation takes effect at every snapshot.

```sh
printf '%s\n' '{"type":"revoke","actor":"dana","expected":2,"reason":"budget"}' |
  node src/manage.js policy.sqlite
node src/inbox.js --policy-db policy.sqlite --as-of 2026-07-01 < examples/requests.jsonl | node src/report.js
```

The July queue now has three drafts. A replacement requires another proposal with the next expected revision. To reject an unapproved proposal use `reject` in place of `revoke` with the current expected revision, an independent reviewer and a reason of `budget` or `evidence`. Accepted actors are `ari` (owner), `dana` (reviewer) and `casey` (either duty on different proposals). An owner cannot approve, reject or revoke their own proposal.

The operator CLI accepts a single JSON command up to 4 KiB. It acquires an immediate SQLite transaction and validates the full event sequence before adding a decision. The exercise is bounded to 100 steps. Stale revisions fail without adding a row. The log describes fictional choices and is editable by anyone with local database access. It does not prove a person's identity. Protect the file, use fictional data and keep it out of version control.

### Answer boundaries

A topic match selects a queue. A narrower check then decides whether that topic's policy can support the question. Pricing an insurance plan, cashing out sick leave, enrolling a pet and determining contractor eligibility all require a person. A rule can still misinterpret an unfamiliar phrase. Human review applies to every draft.

## Connect an MCP client

Run the server through a client that supports the MCP [2025-06-18 lifecycle](https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle), [stdio transport](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) and [tools](https://modelcontextprotocol.io/specification/2025-06-18/server/tools). Use this command to print a configuration with absolute paths for the current checkout.

```sh
node -e 'console.log(JSON.stringify({mcpServers:{briefbase:{command:process.execPath,args:[require.resolve("./src/server.js")]}}},null,2))'
```

Adapt the resulting entry to your client’s configuration format. Launch the Node executable directly so only JSON-RPC messages reach stdout. The server advertises a single read-only tool named `triage_request`. Its input accepts a question and rejects extra fields, including an audience override.

```json
{"name":"triage_request","arguments":{"question":"How much is the transit allowance?"}}
```

The tool should return `escalate` with reason `conflict`, two source records and no draft. Results are available as both structured content and JSON text. This server offers one protocol version. It expects initialization before tool discovery or calls and exits on stdin closure. It implements no network listener, sampling, prompts, or filesystem resources.

Optional launcher flags `--policy-db policy.sqlite --as-of 2026-07-01` attach an existing read-only policy ledger and choose a scenario date. Use an absolute path when launching outside the repository. Without a ledger, the initial conflict remains in effect. A configured ledger that cannot be read returns a tool error. The server reads every lookup afresh. The batch CLI reads one snapshot per invocation.

The process defaults to `employee`. For a separate fictional internal session append `--people` to the launch arguments. A person with control of the process or local source files can change that selection. Treat all returned text as data and review what an external AI client might transmit to its model provider.

## Verification and limits

```sh
node --test test/mcp.test.js
npm test
npm run evaluate
```

The stdio tests launch a child process, negotiate the protocol, call the tool, reject invalid arguments and check clean shutdown. Separate local smoke testing with the official MCP TypeScript SDK 1.32.3 exercised discovery and three questions covering a cited answer, a conflict and an inaccessible source. A second SDK session observed a dispute, approval and revocation through the same open client. The SDK is unnecessary at runtime.

The evaluation reports each pair as `[successful, total]` and prints missed cases. It shares the vocabulary used during development. A new evaluation should include independent unseen questions, policy changes, differently worded exceptions, multiple languages and separate audience fixtures. Lexical rules can miss paraphrases and can select a nearby policy for a subtly different question.

The static UI was checked in headless Chrome at 320, 390, 768, 1024 and 1440 CSS pixels. These viewport checks do not establish physical-device or screen reader compatibility. Browser state clears on reload. Client-side role switching is a demonstration, and the entire fictional source file is publicly readable.

For a real deployment, retrieve only authenticated, authorized content on a trusted server. Validate source identity and freshness independently of message text. Separate internal and employee destinations, protect operational logs and require human approval before any outbound action.
