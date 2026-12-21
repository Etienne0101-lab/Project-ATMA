# ATMA deployment — SnapDeploy + Docker, split by what each can actually do

Checked 2026-12-21. The short version: **SnapDeploy runs the AI
gateway. It does not run Mythic.** Trying to force the whole Mythic
architecture onto a free PaaS is how you get a demo that dies on
first callback. The split below is the ultra-efficient version:
each plane on the cheapest platform that can actually hold it.

## Why SnapDeploy cannot host Mythic (verified limits)

SnapDeploy free tier: up to 4 containers, 512 MB RAM / 0.25 vCPU
each, 100 container-hours/month, sleeps after ~15 min idle
(wakes in 60–90 s), no credit card. Critically for Mythic:
**no Docker Compose, no private container-to-container network,
and no persistent volumes** — each container is deployed
individually and reaches the others over public HTTPS URLs.

Mythic needs the opposite: a persistent Go server + Postgres +
RabbitMQ + Hasura + nginx + agent/C2 services, private
inter-service traffic, disk that survives restarts, and
long-lived callback handling. Four sleeping 512 MB containers
with ephemeral disks and public-only networking cannot hold
that, at any level of optimisation. Paid Always-On removes the
sleep, not the volume/network limits.

## The split that works

```
Pages console (static, free, already live)
  |  chat (x-atma-token)                |  operator login + GraphQL
  v                                     v  (via Tailscale Serve only)
SnapDeploy free container          Oracle Always Free A1 VM (Docker)
  atma-edge-gateway (AI only)        Mythic stack (upstream compose)
  512 MB, sleeps when idle           + same gateway, Mythic proxy ON
  server-side AI key                 2 OCPU / 12 GB, 200 GB storage
  |                                     |
  +--> NVIDIA NIM / Ollama Cloud        +--> agent + C2 containers
       / Featherless (hosted AI)            (opt-in, lab targets only)
```

- **AI plane — SnapDeploy (free) or the Oracle VM.** One small
  Node container, `deploy/Dockerfile.gateway`. Streaming chat,
  server-side key, model pinned server-side. On SnapDeploy it
  sleeps when idle, so first chat after a pause takes the
  60–90 s wake — that is the free-tier trade, stated plainly.
  Co-locating it on the Oracle VM instead removes the wake and
  the 100 h/month cap for zero extra platform cost; SnapDeploy
  is the zero-VM-admin option for AI-only use.
- **Mythic plane — Oracle Always Free A1 + Docker.** Current
  allocation is 2 OCPUs / 12 GB total (halved in 2026 from
  4/24 — size for 2/12 from day one), 200 GB block storage,
  home region only, capacity sometimes unavailable, idle
  instances can be reclaimed. That is enough for Mythic core
  with resource limits and agents/C2 enabled selectively, not
  everything at once. Verify every image has an arm64 build
  before committing to A1; x86-only agent builders are the
  usual failure point, and they stay opt-in.
- **No local Ollama on either plane.** A 7B model would eat
  most of the free VM and still be slow on 2 ARM cores.
  Hosted AI (NVIDIA NIM / Ollama Cloud / Featherless) is the
  efficient route; the gateway is provider-agnostic.

## API key in the repo secret — what it can and cannot do

A GitHub repo secret is readable **only inside a GitHub Actions
runner**. It cannot power real-time browser chat, and it must
never be copied into the Pages bundle. The safe uses are:

1. **Deploy-time injection (the real-time route).** The Actions
   workflow in `deploy/github-workflows/` builds the gateway
   image and, on manual dispatch, writes the provider key into
   the Oracle VM's `deploy/oracle/.env` over SSH (or you paste
   it into SnapDeploy's env dashboard yourself). From then on
   the gateway holds the key server-side and streams chat in
   real time. The browser only ever sends the gateway token.
2. **Scheduled autonomous checks.** Actions cron can call the
   provider / gateway for health checks and briefings and
   publish only status JSON. That is autonomy for monitoring,
   not for Mythic tasking.
3. **Never:** key in `docs/`, key in a workflow_dispatch input
   (inputs are not secret), key echoed in logs, key in an image
   layer. Rotate any key that ever touches one of those.

Name the secret once and tell Muse only the **name**, never
the value. The workflow template tries `ATMA_AI_API_KEY` first.

## Autonomy safeguards (non-negotiable in this design)

- AI autonomy tiers: L0 chat, L1 read-only Mythic status/list,
  L2 proposals (code edits, task drafts), L3 operator-typed,
  operator-confirmed task creation. There is no L4. No
  scheduled job creates Mythic tasks or payloads.
- Gateway token on every AI/Mythic route, model pinned
  server-side, body/token/rate caps, CORS allowlist — see
  `deploy/gateway/atma-edge-gateway.mjs` header. The older
  `agent/atma-gateway.mjs` Groq routes have no token check and
  must not be exposed publicly as-is.
- Mythic ingress is Tailscale Serve only. No public 7443, no
  public gateway-to-Mythic relay on SnapDeploy
  (`ATMA_ENABLE_MYTHIC_PROXY` stays off there).
- Lab scope only: systems you own or are explicitly authorised
  to test. Agent/C2 services are opt-in per engagement, with
  the VM destroyed or snapshotted-clean afterwards.

## Console layout streamlining (spec, not yet applied to docs/)

Main has moved since the local copy this bundle was written
against (Codeine UI), so no `docs/` files are touched here.
The layout to apply on top of current main, in one pass:
one status strip (Pages / AI gateway / Mythic / provider, from
`/gateway/status` + edge-status.json), three modes only —
Demo, Live AI, Live Mythic — with backend fields collapsed
under Connect, chat and the Mythic operator card in one pane,
and every consequential action behind a confirm card showing
exactly what will run. Nothing live-looking in Demo mode.

## Bring-up order

1. SnapDeploy: create app from this repo, Dockerfile
   `deploy/Dockerfile.gateway`, env from
   `deploy/snapdeploy.env.example`, port from `PORT`.
   Test: `/healthz` 200, chat without token 401, chat with
   token streams. Point the console's gateway URL at it for AI.
2. Oracle: create the A1 VM (2 OCPU / 12 GB, Ubuntu arm64),
   install Docker, clone the repo, bring Mythic up on its
   upstream compose, then the gateway:
   `docker compose -f deploy/oracle/docker-compose.gateway.yml up -d --build`
   with `deploy/oracle/.env` filled in on the VM only.
   Expose via Tailscale Serve, never a public port.
3. Actions: copy `deploy/github-workflows/atma-deploy-gateway.yml`
   to `.github/workflows/` yourself (the GitHub App cannot write
   workflows), add the secrets it names, dispatch manually.
