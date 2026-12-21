#!/usr/bin/env node
// Live multi-agent run from the command line.
//   NVIDIA_NIM_API_KEY=... node intelligence/run.mjs "your objective"
// Provider key comes from the environment only (gateway VM,
// SnapDeploy env, or your shell) — never from argv or the repo.
// With no configured provider this exits with instructions instead
// of simulating a collaboration.
import { runObjective } from "./orchestrator.mjs";
import { MemoryStore } from "./memory.mjs";

const objective = process.argv.slice(2).join(" ").trim();
if (!objective) {
  console.error('usage: node intelligence/run.mjs "<objective>"');
  process.exit(2);
}
try {
  const result = await runObjective(objective, { memory: new MemoryStore() });
  console.log(result.synthesis);
  console.log("\n---");
  for (const t of result.tasks) console.log(`${t.state.padEnd(11)} ${t.agent}  ${t.title}`);
  console.log(`calls=${result.metrics.modelCalls} ` +
    `verified=${result.metrics.verified}/${result.metrics.total} ` +
    `route=${result.metrics.route.join(" -> ")}`);
} catch (e) {
  console.error("ATMA run failed:", e.message);
  process.exit(1);
}
