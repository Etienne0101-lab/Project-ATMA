# ATMA deployment runbook — Phase 8

Planes, in bring-up order. Each plane can be killed
independently; emergency shutdown = revoke gateway token +
wipe Android vault + stop the VM.

## 1. Console (GitHub Pages)
Already live: `main` / `/docs`. No secrets in the bundle, ever.
Demo data is fictional and labelled.

## 2. AI gateway (SnapDeploy free or Oracle)
- SnapDeploy: create app from repo `main`, Advanced Options
  **Dockerfile Path = `deploy/Dockerfile.gateway`**, root
  directory blank, port 8787, env vars set **before** first build.
- Oracle: `deploy/oracle/docker-compose.gateway.yml`, loopback
  bind, Tailscale Serve is the only ingress.
- Verify: `GET /healthz` 200, no-token request 401, token chat
  streams. Mythic proxy stays OFF on any public host.

## 3. Intelligence worker (Oracle)
```
docker compose -f deploy/oracle/docker-compose.intelligence.yml up -d --build
```
No inbound ports; durable queue on the `atma-data` volume.
Smoke test before trusting it:
```
ATMA_QUEUE_PATH=/tmp/q.json node intelligence/execution-cli.mjs enqueue health-check '{"url":"https://example.com"}'
ATMA_QUEUE_PATH=/tmp/q.json ATMA_MAX_JOBS=1 node intelligence/worker-main.mjs
node intelligence/benchmark-cli.mjs .   # system benchmarks, expect 8/8
```

## 4. Mythic plane (Oracle, Docker)
Upstream Mythic compose, selective agents/C2, arm64 image
checks, Tailscale Serve only. Lab systems you own or are
explicitly authorised to test. L3 tasking is operator-typed
and operator-confirmed; the model never holds the JWT.

## 5. Android operator
Branch `android-app`; copy
`android/github-workflows/atma-android-build.yml` to
`.github/workflows/` on that branch, run it, download the APK
artifact. Signed release needs `SIGNING_*` repo secrets.
Keys live in the on-device Keystore vault or server-side in
the gateway — never inside the APK.

## Secrets (names only — values never in repo/chat/logs)
| Name | Where it lives |
|---|---|
| `ATMA_AI_API_KEY` / `KINDO_API_KEY` / provider key | SnapDeploy env, Oracle `.env`, or Actions secret for deploy-time injection |
| `ATMA_GATEWAY_TOKEN` | gateway env + operator devices (console/Android vault) |
| `ORACLE_*` | Actions secrets for deploy workflow |
| `SIGNING_*` | Actions secrets for Android release |
| Mythic operator JWT | browser storage / Android vault only, forwarded never stored |

## Backup and restore
Back up: the `atma-data` volume (queue + checkpoints),
Oracle `.env` (offline, encrypted), Android signing keystore.
```
docker run --rm -v atma-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/atma-data-$(date +%F).tar.gz -C /data .
```
Restore is the inverse tar extract into a fresh volume, then
start the worker; lease expiry reclaims any job that was
running when the backup was taken.

## Monitoring
- Gateway `/healthz`; worker JSON logs (`worker-start`,
  per-job `done`/`retry`/`dead` events); queue stats via
  `execution-cli.mjs list`.
- Recurring `health-check` jobs (recurMs) watch the gateway
  and Mythic front end; dead-letter jobs are the alert queue.
- Weekly: posture scan + system benchmarks; regressions are
  proposals for the operator, never auto-applied.

## Rollback
Every plane rolls back by redeploying the previous commit:
Pages (revert commit), SnapDeploy (redeploy prior build),
Oracle (`git checkout <sha>` + compose up), Android (install
prior APK). Queue format is additive JSON; old workers ignore
new fields, new workers read old stores.

## Known open items (owner decisions)
- Accounts: SnapDeploy and/or Oracle not yet created.
- Workflow templates must be copied to `.github/workflows/`
  by the owner (GitHub App cannot write that path).
- Public injector surface in `docs/` flagged by posture scan.
- Live provider proof pending a key in gateway/worker env.
