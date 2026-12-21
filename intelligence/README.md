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
