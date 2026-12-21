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

Validation: `node --test intelligence/test/intelligence.test.mjs` — registry secret
hygiene, stubbed discovery, routing gates, tier ceilings,
evidence/verification gates, memory contradictions, eval math.

Honest limits: capability scores are routing priors until eval
data replaces them; memory retrieval is keyword-scored (vector
interface reserved); no live provider call is made by the tests.
Live proof per provider requires that provider's key in the
gateway environment and a dispatched health/briefing run.
