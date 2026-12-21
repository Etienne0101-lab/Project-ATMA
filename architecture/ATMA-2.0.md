# PROJECT ATMA 2.0 — Autonomous Transcendent Machine Intelligence

**Prime directive, integrated 2026-12-21.** This document governs
platform expansion. Where older docs conflict with it, this wins;
where it conflicts with the safety boundaries below, the
boundaries win. Full audit: `architecture/PHASE-0-AUDIT.md`.

## Mission

Transform Project ATMA from a Mythic console with AI features
into an integrated, AI-native intelligence and orchestration
platform: multistep reasoning, autonomous research, software
engineering, scientific reasoning, multimodal processing, task
decomposition and execution, persistent knowledge, multi-agent
collaboration, long-running projects, continuous evaluation, and
orchestration of external models and tools.

ATMA competes with Mythos-class systems on **measured outcomes
in supported domains**, never on claimed frontier intelligence.
Access to many models is not intelligence; the architecture —
routing, reasoning, verification, memory, evaluation — is the
product. Every capability claim carries a validation procedure
and a measured result, or it is labelled unproven.

## Non-negotiables

1. Do not destroy working functionality. Build on the existing
   foundation; merge or modify rather than delete.
2. No nonfunctional demo represented as a completed feature.
   Demo, simulated, live, and verified are distinct labels,
   shown in the UI and in every report.
3. Task states are **proposed / in progress / completed /
   failed / verified**. Completed requires evidence; verified
   requires independent checking. A model answer alone is
   neither.
4. Credentials never enter public frontend code, the APK, git,
   logs, or model context. Server-side env, Actions secrets,
   and the Android Keystore vault are the only homes.
5. Defensive security posture. Mythic integration is for
   authorized laboratory environments. No unrestricted
   autonomous command execution, payload deployment, or remote
   access. Consequential operations require human approval.
6. Self-improvement is governed: proposals + automated tests +
   approval. The system never silently rewrites its safeguards,
   permissions, or production configuration.
7. Repository content, retrieved documents, and model output
   are untrusted input (prompt-injection boundary).

## Architecture — planes

```
Operator surfaces
  Pages console (static) · ATMA Operator (Android) · Termux client
        |                              |
Intelligence plane (new, intelligence/)
  Provider registry -> Router -> Reasoning (decompose/plan/
  verify/criticise/synthesise/recover/complete) -> Agents
  Memory (episodic/semantic/procedural/project/decision)
  Evaluation harness (benchmarks, metrics, regression)
        |
Execution planes
  SnapDeploy gateway (AI, free, sleeps) · Oracle VM (Mythic +
  gateway + future worker/Postgres) · GitHub Actions (async jobs)
        |
Mythic plane (separated)
  Mythic server/agents/C2 on the Oracle VM, Tailscale-only
  ingress, operator-authenticated, simulated vs live labelled
```

Technology choices, justified against the audit: keep the
static Pages frontend (works, zero-build, phone-tested); Node
for the intelligence core and gateway (existing stack, no new
runtime); Postgres + background worker arrive in Phase 6 on the
Oracle plane when persistent execution needs them — not before.
No React rewrite until the console layout pass proves it needs
one. Modular interfaces everywhere; each component replaceable.

## Intelligence core

- **Provider registry** (`intelligence/providers.mjs`): Groq,
  OpenRouter, Hugging Face, Ollama, DeepSeek, Gemini,
  OpenAI-compatible, Anthropic-compatible, NVIDIA NIM,
  Featherless, Ollama Cloud. Capability, context, tool-use,
  cost and latency metadata; env-key names only, never values;
  model discovery via provider `/models` where permitted.
- **Router** (`intelligence/router.mjs`): scores providers/
  models against task requirements (reasoning, code, context,
  multimodal, latency, cost, reliability), returns a ranked
  fallback chain. Expensive is not assumed better.
- **Agents** (`intelligence/agents.mjs`): ATMA-CORE, RESEARCH,
  ENGINEER, DEBUGGER, ANALYST, SCIENTIST, SECURITY (defensive),
  PLANNER, VERIFIER, OPTIMIZER, DOCUMENTATION, MONITOR — each
  with responsibilities, tools, limits, verification procedure.
  Hierarchical delegation through ATMA-CORE; structured
  message passing; conflicting recommendations resolved by
  evidence, then by the operator.
- **Memory** (`intelligence/memory.mjs`): typed records with
  provenance, timestamp, confidence; contradiction detection;
  inspect/correct/export/delete. Keyword retrieval now, vector
  interface reserved — labelled as such, not faked.
- **Tasks** (`intelligence/tasks.mjs`): dependency-aware
  decomposition, state machine with evidence-gated completion.
- **Evaluation** (`intelligence/eval.mjs`): benchmark schema
  and metrics — success, correctness, completeness,
  hallucination, verification, time, cost per success, human
  interventions. Independently scored sets; real task
  completion over benchmark gaming.

## Autonomy tiers (bind every phase)

L0 chat · L1 read-only status/research · L2 proposals (code,
plans, task drafts) · L3 operator-typed, operator-confirmed
consequential action. There is no L4. Background execution
(Phase 6) runs L0–L2 autonomously and queues L3 for approval.
Emergency shutdown = gateway token revocation + vault wipe +
VM stop; each plane can be killed independently.

## Roadmap and status

| Phase | Scope | Status 2026-12-21 |
|---|---|---|
| 0 Audit | Inventory, debt, security, migration plan | **Done** — `PHASE-0-AUDIT.md` |
| 1 Foundation | Provider abstraction, registry, router, memory, reasoning core | **Foundation shipped** — `intelligence/` + tests; backend hosting = deploy split |
| 2 Multi-agent | Registry, delegation, verification | **Shipped** — orchestrator with planner delegation, parallel execution, verifier rework loop, provider fallback, message bus; stub-proven, live run pending provider key in environment |
| 3 Engineering | Repo ingestion, codebase intelligence, dev/debug agents | **Shipped** — repo index, dependency graph, symbol map, evidence search, feature trace, debt report; verified on fixture + live main (947 files, 89.3% vendored, 101 own files / 17,121 lines) |
| 4 Research/multimodal | Sources, documents, image/audio, evidence | **Shipped** — provenance source fetch (live-proven), claim/evidence grading with contradiction caps, citation validation, document/image/audio ingestion, vision + transcription payload builders |
| 5 Defensive cyber | Mythic adapter hardening, posture, reporting | **Shipped** — posture scanner (live main: 0 critical, CORS wildcard in legacy/Codeine gateways, hardened edge gateway + intelligence clean), Mythic tier guard, defensive XMP injection detector, hash-chained audit log; public injector surface flagged, owner decision pending |
| 6 Execution | Queues, workers, checkpointing, notifications | **Shipped** — durable job queue (atomic store, priority, leases + reclaim, retry/backoff/dead-letter, recurring), worker with standard handlers, L3 approval gate; Postgres/worker hosting on Oracle VM remains deployment step |
| 7 Optimization | Benchmarks, routing/agent tuning, cost | **Shipped** — system benchmarks (8/8 live, no key needed), model benchmark set with check scoring + token-cost estimates, regression detection, governed optimization proposals (never auto-apply) |
| 8 Deployment | Docker, docs, backups, monitoring | **Packaged** — gateway + intelligence Dockerfiles/compose, worker entry point (smoke-proven), deployment runbook with secrets table, backup/restore, monitoring, rollback; accounts + workflow activation pending owner |

## Acceptance criteria — honest status

Met: existing functionality preserved; credentials protected;
demo/live separation; deployment docs for gateway/Android.
Partial: multiple providers configurable (registry + gateway,
live proof per provider pending keys); routing (implemented,
benchmark proof pending); memory (store shipped, cross-session
hosting pending Phase 6); regression tests (intelligence suite;
repo-wide CI pending workflow activation).
Not yet: agent collaboration on live tasks, repository
analysis, isolated code modification, research evidence
pipeline, background tasks surviving browser closure,
persistent execution logs, performance metrics dashboard.
Nothing above is represented as done until its validation runs.

## Migration strategy

Additive first: new planes beside old surfaces, old surfaces
retired only after replacement proof. Console keeps working
throughout. `android-app` merges to main when CI is green.
Gateway consolidation happens behind the hardened edge gateway
interface so console/Android/Termux clients do not change.
Vendored Mythic extraction is its own reviewed change.
