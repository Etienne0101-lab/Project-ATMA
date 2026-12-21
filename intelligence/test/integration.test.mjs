import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runObjective, buildIndex } from "../index.mjs";

// Stub provider capturing prompts; research model call returns
// cited claims JSON, planner returns engineer+research subtasks.
function stub() {
  const prompts = [];
  const fetchImpl = async (url, opts) => {
    const body = JSON.parse(opts.body);
    const system = body.messages[0].content;
    const user = body.messages[1].content;
    prompts.push({ system, user });
    let content;
    if (system.startsWith("You are ATMA-PLANNER")) {
      content = JSON.stringify([
        { title: "Fix gateway token handling", agent: "ATMA-ENGINEER",
          criteria: "file:line cited", dependsOn: [] },
        { title: "gateway token lifetime standards", agent: "ATMA-RESEARCH",
          criteria: "cited claims", dependsOn: [] },
      ]);
    } else if (system.startsWith("You are ATMA-VERIFIER")) {
      content = JSON.stringify({ verified: true, issues: "" });
    } else if (system.startsWith("You are ATMA-RESEARCH")
               && user.includes("Research objective:")) {
      content = JSON.stringify([{ claim: "Tokens should expire",
        evidence: [{ source: 0, stance: "supports", quote: "expire" }] }]);
    } else if (system.startsWith("You are ATMA-CORE")) {
      content = "Synthesis.";
    } else {
      content = "Engineer result citing src/gateway.mjs:2";
    }
    return { ok: true, status: 200,
      json: async () => ({ choices: [{ message: { content } }] }) };
  };
  return { fetchImpl, prompts };
}

test("orchestrator: repo evidence grounds engineer, research pipeline serves RESEARCH", async () => {
  const root = mkdtempSync(join(tmpdir(), "atma-int-"));
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src/gateway.mjs"),
    "// gateway\nexport function checkToken(token) { return Boolean(token); }\n");
  const { fetchImpl, prompts } = stub();
  const pageFetch = async () => ({
    ok: true, status: 200, headers: { get: () => "text/html" },
    arrayBuffer: async () => Buffer.from(
      "<html><title>Std</title><body>Tokens should expire quickly.</body></html>"),
  });
  const r = await runObjective("Harden gateway token handling", {
    env: { NVIDIA_NIM_API_KEY: "stub" }, fetchImpl,
    repoIndex: buildIndex(root),
    research: {
      searchImpl: async () => [{ url: "https://standards.example/tokens" }],
      fetchImpl: pageFetch,
    },
  });
  assert.equal(r.metrics.verified, 2);
  // Engineer prompt carried repository evidence with file:line.
  const engineer = prompts.find((p) => p.system.startsWith("You are ATMA-ENGINEER"));
  assert.match(engineer.user, /Repository evidence/);
  assert.match(engineer.user, /src\/gateway\.mjs/);
  assert.match(engineer.user, /L2: export function checkToken/);
  // Research task output is graded cited claims, not free text.
  const researchTask = r.tasks.find((t) => t.agent === "ATMA-RESEARCH");
  assert.match(researchTask.output, /Tokens should expire \(confidence/);
  assert.match(researchTask.output, /supports: https:\/\/standards\.example\/tokens/);
  assert.ok(r.messages.some((m) => m.type === "repo-evidence"));
  assert.ok(r.messages.some((m) => m.type === "research-result"));
});
