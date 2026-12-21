#!/usr/bin/env node
// ATMA intelligence worker — Phase 8 deployment entry point.
// Runs the Phase 6 queue worker with standard handlers.
// Env: ATMA_QUEUE_PATH (default /data/atma-queue.json),
//      ATMA_WORKER_ID, ATMA_MAX_JOBS (test/smoke), provider keys
//      for objective/research handlers (see providers.mjs).
// L3 jobs still wait for operator approval; the worker never
// approves its own work. Graceful shutdown on SIGTERM/SIGINT:
// current job finishes, queue checkpoint is already durable.
import { JobQueue, Worker, standardHandlers } from "./execution.mjs";
import { runObjective } from "./orchestrator.mjs";
import { researchObjective } from "./research.mjs";
import { buildIndex } from "./repo.mjs";
import { postureScan } from "./security.mjs";

const queue = new JobQueue({
  storePath: process.env.ATMA_QUEUE_PATH || "/data/atma-queue.json",
});
const worker = new Worker(queue,
  standardHandlers({ runObjective, researchObjective, buildIndex, postureScan }),
  { workerId: process.env.ATMA_WORKER_ID || "atma-worker-1",
    notify: async (event, job) =>
      console.log(JSON.stringify({ event, job: job.id, type: job.type })) });

for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => { worker.stop(); });
}

console.log(JSON.stringify({
  event: "worker-start", queue: queue.stats(),
  awaitingApproval: queue.jobs.filter((j) => j.state === "awaiting_approval").length,
}));
const maxJobs = Number(process.env.ATMA_MAX_JOBS || Infinity);
const processed = await worker.runLoop({ pollMs: 2000, maxJobs });
console.log(JSON.stringify({ event: "worker-stop", processed, queue: queue.stats() }));
