# ATMA 2.0 — Phase 0 repository audit

Audited 2026-12-21 against main `b26ff670` (933 files, ~60 MB),
plus branches `termux-android` (`a4dc4940`) and `android-app`
(`cd295e9b`). Method: fresh clone, text inventory. No repo code
was executed for this audit.

## Inventory by area

| Area | Files | Size | What it is |
|---|---:|---:|---|
| `mythic-server/` | 846 | 47 MB | Vendored upstream Mythic 3.4.36 snapshot (Go server, React UI, CLI, Hasura) + Codeine/injector additions |
| `docs/` | 16 | 324 KB | Pages console: `app-v6.js` live, `deephat.js`, backend JSON, injector page |
| `agent/` | 14 | 260 KB | Missions agent, scheduler, key probe, edge test, two gateways, Codeine assistant/gateway/model manager/training |
| `lab/` | 29 | 332 KB | Native systemd Mythic stack + installers, edge guide |
| `deploy/` | 7 | 36 KB | SnapDeploy/Oracle split, hardened edge gateway (2026-12-21) |
| `github-workflows/` | 8 | 48 KB | Workflow templates — **no `.github/` directory exists**, so none are active |
| `server/` | 3 | 24 KB | Mythic launcher, Ollama setup |
| root | — | — | Codeine compose files ×3, Dockerfile, test report + 2 test scripts |

Branches: `termux-android` adds the Termux operator client;
`android-app` adds the ATMA Operator Android app. Neither is on
main yet.

## Functional components (retain)

- **Pages console** — Dashboard, Callbacks (labelled demo),
  Operations, Payload Builder (configuration-only), C2 Profiles,
  Files, Catalog Import, Connect, ATMA Assistant, Missions,
  DeepHat/Codeine chat, Live Mythic tab. Working, public, keep.
- **Serverless backend pattern** — Actions as borrowed backend,
  git as database, verdict-only key handling. Keep for async
  jobs; it is not a real-time backend and must stop being
  described as one.
- **Native Mythic stack** (`lab/native/`) — verified end-to-end
  in a sandbox (core, 8 payload types, 8 C2 profiles, live
  callback/tasking). Keep as the lab deployment reference.
- **Deploy split** (`deploy/`) — SnapDeploy AI plane, Oracle
  Mythic plane, hardened gateway. This is the Phase 8 seed.
- **Android + Termux clients** — operator terminals with native
  vault (Android) / env-key client (Termux). Keep; merge
  `android-app` to main when its CI build is green.

## Incomplete / duplicated (upgrade or consolidate)

- **Three gateway implementations** (`agent/atma-gateway.mjs`,
  `agent/codeine_gateway.mjs`, `deploy/gateway/atma-edge-gateway.mjs`)
  with different auth postures. The old gateway's Groq routes
  have **no token check**. Consolidate on the hardened edge
  gateway; retire the others behind it.
- **Stale console bundles** — `app.js`, `app-v4.js`, `app-v5.js`
  ship alongside live `app-v6.js`. Archive or delete after
  confirming nothing references them.
- **Vendored Mythic snapshot** is 78% of repo size, duplicates
  upstream, and ages silently. Pin version, document provenance,
  plan extraction to a submodule or release artifact.
- **No active workflows** — 8 templates, 0 installed. Every
  "backend" claim depending on them is currently inert.
- **Codeine claims vs proof** — test report asserts 13/13 backend
  tests; gateway 7/12 with backends unconfigured. Treat as
  claims until rerun in CI.
- **No intelligence core** — providers are wired per-surface
  (console panel, gateway env, Termux env) with no shared
  registry, router, memory, agent model, or evaluation. This is
  the Phase 1 gap `intelligence/` now fills.

## Security findings

1. `docs/injector.html` is publicly served from Pages. It is an
   XMP prompt-injection tool. Under ATMA 2.0 Section VIII this
   does not belong on the public surface of a defensive
   platform. Recommendation stands: remove from `docs/`
   (owner decision, not done unilaterally).
2. Old gateway must never be exposed publicly (unauthenticated
   AI routes, `CORS *`, localhost bind is its only protection).
3. Console stores provider keys in browser `localStorage` —
   acceptable for a personal console, superseded by gateway
   server-side keys and the Android Keystore vault.
4. No auth/RBAC/audit on any ATMA-owned backend yet; gateway
   token + Mythic's own auth are the current boundary.
5. Repo secrets are handled correctly everywhere they are used:
   Actions-only, verdict/status output, never in bundles.

## Deployment constraints (measured, not assumed)

- SnapDeploy free: 4×512 MB, 100 h/mo, sleeps, no Compose /
  private network / volumes → AI gateway only.
- Oracle Always Free A1: 2 OCPU / 12 GB → Mythic core with
  limits, agents/C2 selective, arm64 image check required.
- Pages: static only, public repo required on current plan.
- Phone: operator terminal only; no Mythic server, no 7B model.
- GitHub App cannot write `.github/workflows/`; workflow
  activation is always an owner copy step.

## Retain / upgrade / replace / expand

- **Retain:** console, native stack, deploy split, Android/
  Termux clients, serverless async pattern, secret discipline.
- **Upgrade:** gateway consolidation, console layout (status
  strip, three modes), workflow activation, Codeine CI proof.
- **Replace:** per-surface provider wiring → `intelligence/`
  registry/router; git-as-database for anything real-time →
  backend worker + Postgres on the Oracle plane (Phase 6).
- **Expand:** agent registry, persistent memory, research and
  multimodal pipelines, defensive cyber workspace, evaluation
  harness — in roadmap order, each with validation.
