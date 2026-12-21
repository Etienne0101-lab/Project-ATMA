// ATMA evaluation harness — measured capability, not marketing.
// A benchmark run records outcomes per task; summaries compare
// systems (ATMA configurations or frontier models) on equivalent
// tasks. Independently scored sets only; see architecture/ATMA-2.0.md.
export const BENCHMARK_DOMAINS = [
  "reasoning", "planning", "software-engineering", "debugging",
  "research", "mathematics", "document-analysis", "multimodal",
  "task-completion", "long-running", "memory-retrieval", "agent-coordination",
];

export function summarizeRun(results) {
  if (!results.length) return { tasks: 0 };
  const n = results.length;
  const sum = (f) => results.reduce((a, r) => a + (f(r) || 0), 0);
  const successes = results.filter((r) => r.success).length;
  return {
    tasks: n,
    successRate: successes / n,
    correctness: sum((r) => r.correctness) / n,
    completeness: sum((r) => r.completeness) / n,
    hallucinationRate: sum((r) => r.hallucinations) / n,
    verificationRate: results.filter((r) => r.verified).length / n,
    meanSeconds: sum((r) => r.seconds) / n,
    costPerSuccess: successes ? sum((r) => r.cost) / successes : null,
    meanInterventions: sum((r) => r.interventions) / n,
  };
}

/** Compare two runs domain by domain; returns per-domain deltas. */
export function compareRuns(a, b) {
  const byDomain = (results) => {
    const out = {};
    for (const d of BENCHMARK_DOMAINS) {
      const subset = results.filter((r) => r.domain === d);
      if (subset.length) out[d] = summarizeRun(subset);
    }
    return out;
  };
  const da = byDomain(a), db = byDomain(b);
  const domains = [...new Set([...Object.keys(da), ...Object.keys(db)])];
  return Object.fromEntries(domains.map((d) => [d, {
    a: da[d] || null, b: db[d] || null,
    successDelta: (db[d]?.successRate ?? 0) - (da[d]?.successRate ?? 0),
  }]));
}
