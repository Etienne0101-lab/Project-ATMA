import { test } from "node:test";
import assert from "node:assert/strict";
import {
  configuredProviders, discoverModels, route, AGENTS, canDelegate,
  createTask, transition, readyTasks, MemoryStore, summarizeRun, compareRuns,
} from "../index.mjs";

test("registry: configured by env name, values never exposed", () => {
  const env = { NVIDIA_NIM_API_KEY: "secret-value" };
  const out = configuredProviders(env);
  assert.equal(out.find((c) => c.id === "nvidia").configured, true);
  assert.equal(out.find((c) => c.id === "groq").configured, false);
  assert.ok(!JSON.stringify(out).includes("secret-value"));
});

test("discovery: stubbed /models, key sent but not returned", async () => {
  let seenAuth = "";
  const fetchImpl = async (url, opts) => {
    seenAuth = opts.headers.Authorization;
    return { ok: true, status: 200,
      json: async () => ({ data: [{ id: "m1" }, { id: "m2" }] }) };
  };
  const r = await discoverModels("groq", { env: { GROQ_API_KEY: "k" }, fetchImpl });
  assert.deepEqual(r.models, ["m1", "m2"]);
  assert.equal(seenAuth, "Bearer k");
  assert.ok(!JSON.stringify(r).includes('"k"'));
});

test("router: requirement fit, context/tool gates, fallback order", () => {
  const env = { NVIDIA_NIM_API_KEY: "x", GEMINI_API_KEY: "y", FEATHERLESS_API_KEY: "z" };
  const ranked = route({ reasoning: 1, code: 0, multimodal: 1, minContext: 100000 }, env);
  assert.equal(ranked[0].provider, "gemini"); // multimodal + 1M context
  assert.ok(!ranked.some((r) => r.provider === "featherless")); // 32k context gated out
  const toolRanked = route({ needsToolUse: true }, env);
  assert.ok(!toolRanked.some((r) => r.provider === "featherless")); // no tool use
  assert.deepEqual(route({}, {}).filter((r) => r.provider !== "ollama"), []);
});

test("agents: 12 registered, tier ceilings enforced", () => {
  assert.equal(AGENTS.length, 12);
  assert.equal(canDelegate("ATMA-ENGINEER", 2), true);
  assert.equal(canDelegate("ATMA-ENGINEER", 3), false);
  assert.equal(canDelegate("ATMA-SECURITY", 3), false);
  assert.equal(canDelegate("NOPE", 0), false);
});

test("tasks: evidence-gated completion, independent verification, DAG", () => {
  const a = createTask({ title: "audit", agent: "ATMA-ENGINEER" });
  const b = createTask({ title: "fix", agent: "ATMA-ENGINEER", dependsOn: [a.id] });
  assert.deepEqual(readyTasks([a, b]), [a.id]);
  transition(a, "in_progress");
  assert.throws(() => transition(a, "completed"), /evidence/);
  transition(a, "completed", { evidence: "test output" });
  assert.throws(() => transition(a, "verified", { verifier: "ATMA-ENGINEER" }), /own task/);
  transition(a, "verified", { verifier: "ATMA-VERIFIER" });
  assert.deepEqual(readyTasks([a, b]), [b.id]);
  const c = createTask({ title: "loop", dependsOn: [] });
  c.dependsOn = [c.id];
  assert.throws(() => readyTasks([c]), /cycle/);
});

test("memory: typed records, contradiction flag, search, correct, delete", () => {
  const m = new MemoryStore();
  const r1 = m.add({ type: "project", subject: "gateway", predicate: "host", value: "snapdeploy" });
  const r2 = m.add({ type: "project", subject: "gateway", predicate: "host", value: "oracle" });
  assert.deepEqual(r2.contradicts, [r1.id]);
  assert.equal(m.search("gateway host").length, 2);
  m.correct(r1.id, "oracle");
  assert.deepEqual(m.search("snapdeploy").length, 0);
  assert.equal(m.remove(r2.id), true);
  assert.throws(() => m.add({ type: "bogus", subject: "x", value: 1 }), /unknown memory type/);
});

test("eval: summary metrics and domain comparison", () => {
  const run = [
    { domain: "reasoning", success: true, correctness: 1, completeness: 0.9,
      hallucinations: 0, verified: true, seconds: 10, cost: 0.02, interventions: 0 },
    { domain: "reasoning", success: false, correctness: 0.4, completeness: 0.5,
      hallucinations: 1, verified: false, seconds: 20, cost: 0.02, interventions: 1 },
  ];
  const s = summarizeRun(run);
  assert.equal(s.successRate, 0.5);
  assert.equal(s.costPerSuccess, 0.04);
  const cmp = compareRuns(run, run.map((r) => ({ ...r, success: true })));
  assert.equal(cmp.reasoning.successDelta, 0.5);
});
