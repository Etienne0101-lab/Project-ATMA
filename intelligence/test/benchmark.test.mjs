import { test } from "node:test";
import assert from "node:assert/strict";
import {
  runBenchmarks, detectRegressions, optimizationProposals,
} from "../index.mjs";

test("system benchmarks all pass without a provider key", async () => {
  const { results, summary } = await runBenchmarks({ systemOnly: true });
  assert.ok(results.length >= 7);
  assert.equal(summary.successRate, 1,
    JSON.stringify(results.filter((r) => !r.success)));
});

test("model benchmarks scored by checks, stub model", async () => {
  const answers = {
    "17 * 24": "408", "log requests": "yes",
    "function named add": "function add(a,b){return a+b}",
    "EADDRINUSE": "the port is already in use",
    "3 steps": "1. build\n2. push\n3. run",
  };
  const askModel = async (prompt) => {
    for (const [k, v] of Object.entries(answers)) if (prompt.includes(k)) return v;
    return "unknown";
  };
  const { results } = await runBenchmarks({ askModel });
  const model = results.filter((r) => r.kind === "model");
  assert.equal(model.length, 5);
  assert.ok(model.every((r) => r.success), JSON.stringify(model));
  assert.ok(model.every((r) => r.cost > 0)); // token estimate recorded
});

test("regression detection and governed optimization proposals", async () => {
  const baseline = [{ domain: "reasoning", success: true, correctness: 1,
    completeness: 1, hallucinations: 0, verified: true, seconds: 1, cost: 1, interventions: 0 }];
  const current = [{ ...baseline[0], success: false, correctness: 0 }];
  const regs = detectRegressions(baseline, current);
  assert.equal(regs.length, 1);
  assert.equal(regs[0].domain, "reasoning");

  const proposals = optimizationProposals([
    { provider: "kindo", model: "m1", success: true, seconds: 1 },
    { provider: "kindo", model: "m1", success: true, seconds: 2 },
    { provider: "groq", model: "m2", success: false, seconds: 1 },
    { provider: "groq", model: "m2", success: false, seconds: 1 },
  ]);
  assert.match(proposals.find((p) => p.target.startsWith("kindo")).proposal, /raise/);
  assert.match(proposals.find((p) => p.target.startsWith("groq")).proposal, /demote/);
  assert.ok(proposals.every((p) => p.requiresApproval));
});
