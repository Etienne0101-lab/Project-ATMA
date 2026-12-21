#!/usr/bin/env node
// Execution queue CLI. Store: $ATMA_QUEUE_PATH or ./atma-queue.json
//   node intelligence/execution-cli.mjs enqueue health-check '{"url":"https://example.com"}'
//   node intelligence/execution-cli.mjs list
//   node intelligence/execution-cli.mjs approve <job-id>
//   node intelligence/execution-cli.mjs run-once
import { JobQueue, Worker, standardHandlers } from "./execution.mjs";
import { buildIndex, postureScan, runObjective, researchObjective } from "./index.mjs";

const queue = new JobQueue({ storePath: process.env.ATMA_QUEUE_PATH || "./atma-queue.json" });
const [cmd, ...args] = process.argv.slice(2);

if (cmd === "enqueue") {
  const [type, payloadJson, tier] = args;
  const job = queue.enqueue({
    type, payload: payloadJson ? JSON.parse(payloadJson) : {},
    tier: tier ? Number(tier) : 1,
  });
  console.log(job.id, job.state);
} else if (cmd === "list") {
  for (const j of queue.jobs) {
    console.log(`${j.id}  ${j.state.padEnd(18)} tier=${j.tier} ${j.type} attempts=${j.attempts}`);
  }
  console.log(JSON.stringify(queue.stats()));
} else if (cmd === "approve") {
  console.log(queue.approve(args[0]).id, "approved -> queued");
} else if (cmd === "run-once") {
  const worker = new Worker(queue,
    standardHandlers({ runObjective, researchObjective, buildIndex, postureScan }));
  const r = await worker.runOnce();
  console.log(r ? `${r.job.id} ${r.ok ? "done" : "failed: " + r.error}` : "no due jobs");
} else {
  console.error("usage: enqueue <type> [json] [tier] | list | approve <id> | run-once");
  process.exit(2);
}
