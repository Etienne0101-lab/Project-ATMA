#!/usr/bin/env node
// Run system benchmarks (no provider key needed).
//   node intelligence/benchmark-cli.mjs [repo-root]
import { runBenchmarks } from "./benchmark.mjs";
import { buildIndex } from "./repo.mjs";

const root = process.argv[2];
const { results, summary } = await runBenchmarks({
  systemOnly: true,
  repoIndex: root ? buildIndex(root) : null,
});
for (const r of results) {
  console.log(`${r.success ? "PASS" : "FAIL"}  ${r.domain.padEnd(22)} ${r.id}`);
}
console.log(`\n${results.filter((r) => r.success).length}/${results.length} passed, ` +
  `successRate=${summary.successRate.toFixed(2)}`);
process.exit(results.every((r) => r.success) ? 0 : 1);
