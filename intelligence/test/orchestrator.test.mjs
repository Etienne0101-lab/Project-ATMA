import { test } from "node:test";
import assert from "node:assert/strict";
import { runObjective, MemoryStore } from "../index.mjs";

// Stub provider: answers by agent identity in the system prompt.
// This is stub proof of collaboration mechanics, not live proof.
function stubFetch({ failFirstVerify = false, failProvider = null } = {}) {
  let verifyCalls = 0;
  const seen = [];
  const fetchImpl = async (url, opts) => {
    if (failProvider && url.includes(failProvider)) {
      return { ok: false, status: 503, json: async () => ({}) };
    }
    const body = JSON.parse(opts.body);
    const system = body.messages[0].content;
    const user = body.messages[1].content;
    seen.push(system.split(",")[0]);
    let content;
    if (system.startsWith("You are ATMA-PLANNER")) {
      content = JSON.stringify([
        { title: "Research the topic", agent: "ATMA-RESEARCH", criteria: "cited facts", dependsOn: [] },
        { title: "Analyse findings", agent: "ATMA-ANALYST", criteria: "quantified conclusion", dependsOn: [0] },
        { title: "Draft documentation", agent: "ATMA-DOCUMENTATION", criteria: "clear summary", dependsOn: [] },
      ]);
    } else if (system.startsWith("You are ATMA-VERIFIER")) {
      verifyCalls++;
      content = failFirstVerify && verifyCalls === 1
        ? JSON.stringify({ verified: false, issues: "missing citations" })
        : JSON.stringify({ verified: true, issues: "" });
    } else if (system.startsWith("You are ATMA-CORE")) {
      content = "Synthesis from verified subtasks.";
    } else {
      content = `Result for: ${user.match(/Your subtask: (.+)/)?.[1]} with evidence.`;
    }
    return { ok: true, status: 200,
      json: async () => ({ choices: [{ message: { content } }] }) };
  };
  return { fetchImpl, seen };
}

const env = { NVIDIA_NIM_API_KEY: "stub-key", GEMINI_API_KEY: "stub-key-2" };

test("collaboration: plan, delegate, verify, synthesise", async () => {
  const { fetchImpl, seen } = stubFetch();
  const memory = new MemoryStore();
  const r = await runObjective("Assess gateway options", { env, fetchImpl, memory });
  assert.equal(r.metrics.verified, 3);
  assert.equal(r.metrics.total, 3);
  assert.ok(r.tasks.every((t) => t.state === "verified"));
  assert.match(r.synthesis, /Synthesis/);
  // Planner first, verifier involved, CORE last.
  assert.match(seen[0], /ATMA-PLANNER/);
  assert.ok(seen.some((s) => s.includes("ATMA-VERIFIER")));
  assert.match(seen[seen.length - 1], /ATMA-CORE/);
  // Structured message log + memory record.
  assert.ok(r.messages.some((m) => m.type === "plan"));
  assert.ok(r.messages.filter((m) => m.type === "verdict").length >= 3);
  assert.equal(memory.search("objective").length, 1);
  assert.ok(!JSON.stringify(r).includes("stub-key"));
});

test("verification failure triggers one rework round", async () => {
  const { fetchImpl } = stubFetch({ failFirstVerify: true });
  const r = await runObjective("Assess gateway options", { env, fetchImpl });
  assert.equal(r.metrics.verified, 3);
  assert.ok(r.messages.filter((m) => m.type === "verdict").length >= 4);
});

test("provider failure falls back along the route chain", async () => {
  // Router ranks Gemini first for multimodal; force it to fail.
  const { fetchImpl } = stubFetch({ failProvider: "generativelanguage" });
  const r = await runObjective("Describe this diagram",
    { env, fetchImpl, requirements: { multimodal: 1 } });
  assert.equal(r.metrics.verified, 3);
  assert.ok(r.messages.some((m) => m.type === "model-failure"));
});

test("no configured provider refuses instead of simulating", async () => {
  await assert.rejects(
    runObjective("anything", { env: {}, fetchImpl: async () => { throw new Error("unreachable"); },
      requirements: { minContext: 200000 } }),
    /no configured provider/);
});
