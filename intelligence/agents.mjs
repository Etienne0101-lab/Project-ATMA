// ATMA agent registry — specialized agents under ATMA-CORE.
// Every agent: responsibilities, tools, limits, verification.
// Autonomy tiers (architecture/ATMA-2.0.md): L0 chat, L1 read-only,
// L2 proposals, L3 operator-confirmed. No agent exceeds L2 alone.
export const AGENTS = [
  { id: "ATMA-CORE", role: "Primary intelligence and orchestration", maxTier: 2,
    tools: ["route", "delegate", "memory"], verify: "ATMA-VERIFIER review of consequential output" },
  { id: "ATMA-RESEARCH", role: "Research and information acquisition", maxTier: 1,
    tools: ["web-search", "source-fetch", "memory"], verify: "Citations preserved; fact/hypothesis labelled" },
  { id: "ATMA-ENGINEER", role: "Software development and architecture", maxTier: 2,
    tools: ["repo-read", "code-proposal", "test-run"], verify: "Tests pass in isolation; approval before merge" },
  { id: "ATMA-DEBUGGER", role: "Error detection and debugging", maxTier: 2,
    tools: ["repo-read", "log-analysis", "test-run"], verify: "Reproduction before fix; regression after" },
  { id: "ATMA-ANALYST", role: "Data analysis and interpretation", maxTier: 1,
    tools: ["dataset-read", "compute"], verify: "Method and data provenance stated" },
  { id: "ATMA-SCIENTIST", role: "Scientific and mathematical research", maxTier: 1,
    tools: ["compute", "literature", "memory"], verify: "Independent recomputation of key results" },
  { id: "ATMA-SECURITY", role: "Defensive security assessment", maxTier: 1,
    tools: ["config-audit", "dependency-scan", "mythic-read"], verify: "Authorized-lab scope check; findings with remediation" },
  { id: "ATMA-PLANNER", role: "Project planning and task decomposition", maxTier: 2,
    tools: ["tasks", "memory"], verify: "Dependency graph acyclic; completion criteria explicit" },
  { id: "ATMA-VERIFIER", role: "Independent validation", maxTier: 1,
    tools: ["evidence-read", "test-run"], verify: "Never verifies its own output" },
  { id: "ATMA-OPTIMIZER", role: "Performance and resource optimization", maxTier: 2,
    tools: ["metrics", "eval"], verify: "Before/after measurement, no safeguard changes" },
  { id: "ATMA-DOCUMENTATION", role: "Technical documentation", maxTier: 2,
    tools: ["repo-read", "memory"], verify: "Claims checked against source" },
  { id: "ATMA-MONITOR", role: "System health and continuous monitoring", maxTier: 1,
    tools: ["health-check", "metrics"], verify: "Alerts carry observed values, not inferences" },
];

export function agentById(id) {
  return AGENTS.find((a) => a.id === id) || null;
}

/** Delegation guard: tier ceiling and known-agent checks. */
export function canDelegate(agentId, tier) {
  const a = agentById(agentId);
  return Boolean(a) && tier <= a.maxTier;
}
