# ATMA intelligence core (Phase 1 foundation)

Governed by `architecture/ATMA-2.0.md`. Zero dependencies, Node ≥ 20.

| Module | Purpose |
|---|---|
| `providers.mjs` | Provider/model registry, env-key names, model discovery |
| `router.mjs` | Requirement-aware model routing with fallback chain |
| `agents.mjs` | 12-agent registry, autonomy-tier delegation guard |
| `tasks.mjs` | Decomposition DAG, evidence-gated task states |
| `memory.mjs` | Typed persistent memory, provenance, contradictions |
| `eval.mjs` | Benchmark domains, run metrics, system comparison |
| `orchestrator.mjs` | Phase 2 live multi-agent collaboration (below) |
| `run.mjs` | CLI: `node intelligence/run.mjs "<objective>"` |
| `repo.mjs` | Phase 3 repository intelligence (below) |
| `repo-cli.mjs` | CLI: report or evidence search over a repo tree |
| `research.mjs` | Phase 4 research + multimodal (below) |
| `research-cli.mjs` | CLI: fetch one source with provenance |
| `security.mjs` | Phase 5 defensive hardening (below) |
| `execution.mjs` | Phase 6 queues + workers (below) |
| `execution-cli.mjs` | CLI: enqueue/list/approve/run-once |
| `benchmark.mjs` | Phase 7 benchmarks + optimization (below) |
| `benchmark-cli.mjs` | CLI: run system benchmarks |
| `worker-main.mjs` | Phase 8 worker entry point (Docker CMD) |

Deployment packaging and the full runbook live in
`deploy/DEPLOYMENT.md` (planes, secrets by name, backup/
restore, monitoring, rollback, open owner decisions).

## Phase 7 — benchmarks and optimization

System benchmarks deterministically check platform components
(router honesty, memory contradictions, claim grading, tier
guards, queue gate, XMP detector, repo evidence) — measurable
with no provider key. Model benchmarks score prompts by
exact/contains/regex checks with latency and token-cost
estimates through any injected model. `detectRegressions()`
flags per-domain success drops vs a baseline.
`optimizationProposals()` turns measured provider observations
into raise/keep/demote proposals that require operator
approval — priors are never silently rewritten.

## Phase 6 — execution queues and workers

`JobQueue` is durable via an atomic JSON store checkpointed on
every transition: priority claiming, worker leases with expiry
reclaim after crashes, retry with exponential backoff into
dead-letter, recurring jobs, cancellation, full job history.
Tier gate is executable: L0–L2 run autonomously, L3 sits in
`awaiting_approval` until the operator approves, L4 is rejected.
`Worker` runs handlers with notification hooks;
`standardHandlers()` wires objective/research/repo-scan/
health-check from the earlier phases.

## Phase 5 — defensive cyber

`postureScan()` runs secret/CORS/localStorage/eval/innerHTML/
cleartext/TLS rules over the repo index with secrets redacted,
and flags instruction-injection tooling served from the public
docs tree as an owner decision. `guardMythicCommand()` enforces
tiers: reads L1, task creation L3 operator-confirmed only.
`scanImageMetadata()` defensively detects instruction-bearing
XMP so it can be stripped before model ingestion. `AuditLog`
is a hash-chained, tamper-evident record.

## Phase 4 — research and multimodal

`fetchSource()` retrieves with provenance (URL, time, SHA-256,
script/style stripping). `researchObjective()` runs search →
fetch → model claim extraction, validates every citation against
fetched sources (unresolvable = rejected claim), grades
confidence from independent supporting domains, and caps +
flags contradicted claims instead of averaging them away.
Search and model are injected; without them it refuses rather
than simulating research. Multimodal: text/CSV/JSON document
ingestion, PNG/JPEG and WAV header metadata, OpenAI-compatible
vision content parts, and a transcription request spec.
PDF/binary extraction and mp3/ogg parsing are explicitly not
claimed.

## Phase 3 — repository intelligence

`buildIndex()` inventories a tree (vendored roots separated),
parses imports into a dependency graph, extracts symbols, and
collects TODO/FIXME debt. `searchRepo()` answers from evidence —
ranked files with line snippets, path/symbol matches first,
vendored excluded by default. `traceFeature()` adds inbound /
outbound dependency edges; `architectureSummary()` maps entry
points and import hubs; `debtReport()` surfaces largest files,
duplicate basenames, orphan modules, and vendored share.
Read-only: it proposes, never edits.

## Phase 2 — live multi-agent collaboration

`runObjective()` in `orchestrator.mjs`: ATMA-PLANNER decomposes,
specialized agents execute in dependency order (independent tasks
in parallel), ATMA-VERIFIER independently assesses each result
and can force one rework round, ATMA-CORE synthesises from
verified output only and labels anything unverified. Structured
message bus log, provider fallback along the router chain,
tier-checked delegation (max L2), memory context + episodic
record. Live means real provider calls when a key is configured
in the environment; with none configured it refuses to run
rather than simulating collaboration.

Validation: `node --test intelligence/test/intelligence.test.mjs intelligence/test/orchestrator.test.mjs`
— registry secret hygiene, stubbed discovery, routing gates,
tier ceilings, evidence/verification gates, memory
contradictions, eval math, plus collaboration mechanics against
a stub provider (plan/delegate/parallel/verify/rework/fallback).
Stub proof is not live proof: first live run needs a provider
key in the gateway/VM environment.

Honest limits: capability scores are routing priors until eval
data replaces them; memory retrieval is keyword-scored (vector
interface reserved); no live provider call is made by the tests.
Live proof per provider requires that provider's key in the
gateway environment and a dispatched health/briefing run.
