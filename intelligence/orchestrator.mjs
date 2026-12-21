// ATMA Phase 2 — live multi-agent collaboration.
//
// ATMA-CORE coordinates; ATMA-PLANNER decomposes; specialized
// agents execute in dependency order (independent tasks in
// parallel); ATMA-VERIFIER independently assesses each result and
// can send it back for one rework round; ATMA-CORE synthesises
// from verified output only, labelling anything unverified.
//
// Live means real provider calls through the router when a key is
// configured in the environment. With no configured provider this
// refuses to run rather than simulating collaboration. Tests
// inject a stub fetch and are labelled as stub proof.
//
// Autonomy: every delegation is tier-checked (max L2). Nothing
// here creates Mythic tasks, payloads, or merges code.
import { AGENTS, agentById, canDelegate } from "./agents.mjs";
import { providerById } from "./providers.mjs";
import { route } from "./router.mjs";
import { createTask, transition, readyTasks } from "./tasks.mjs";
import { searchRepo } from "./repo.mjs";
import { researchObjective, formatCitations } from "./research.mjs";

// Agents grounded in repository evidence when an index is supplied.
const REPO_AGENTS = new Set([
  "ATMA-ENGINEER", "ATMA-DEBUGGER", "ATMA-ANALYST",
  "ATMA-DOCUMENTATION", "ATMA-SECURITY", "ATMA-OPTIMIZER",
]);

export class MessageBus {
  constructor() { this.log = []; }
  post(from, to, type, payload) {
    const msg = { at: Date.now(), from, to, type, payload };
    this.log.push(msg);
    return msg;
  }
}

const AGENT_PROMPTS = Object.fromEntries(AGENTS.map((a) => [a.id,
  `You are ${a.id}, ${a.role} in Project ATMA. ` +
  `Verification standard: ${a.verify}. ` +
  `Distinguish facts, hypotheses, and speculation. ` +
  `Never claim a task is complete without evidence.`]));

function parseJson(text, fallback = null) {
  try { return JSON.parse(text); } catch { /* try fenced */ }
  const m = String(text).match(/\[[\s\S]*\]|\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* fall through */ } }
  return fallback;
}

async function callModel({ routeChain, env, fetchImpl, messages, maxTokens, timeoutMs, bus, agentId }) {
  let lastError = null;
  for (const hop of routeChain) {
    const provider = providerById(hop.provider);
    const keyName = provider.keyEnv.find((n) => env[n]);
    const headers = { "Content-Type": "application/json" };
    if (keyName) headers.Authorization = "Bearer " + env[keyName];
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetchImpl(provider.baseUrl + "/chat/completions", {
        method: "POST", signal: ctl.signal, headers,
        body: JSON.stringify({ model: hop.model, messages, max_tokens: maxTokens }),
      });
      if (!r.ok) throw new Error(`${hop.provider} HTTP ${r.status}`);
      const data = await r.json();
      const content = data.choices?.[0]?.message?.content ?? "";
      if (!content) throw new Error(`${hop.provider} empty response`);
      bus.post(agentId, "ATMA-CORE", "model-response",
        { provider: hop.provider, model: hop.model, chars: content.length });
      return { content, provider: hop.provider, model: hop.model };
    } catch (e) {
      lastError = e;
      bus.post(agentId, "ATMA-CORE", "model-failure",
        { provider: hop.provider, error: String(e.message || e) });
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new Error("no route available");
}

export async function runObjective(objective, {
  env = process.env, fetchImpl = fetch, memory = null,
  requirements = {}, maxSubtasks = 6, maxTokens = 1200, timeoutMs = 60_000,
  repoIndex = null, research = null,
} = {}) {
  if (!objective?.trim()) throw new Error("objective required");
  const routeChain = route(requirements, env);
  if (!routeChain.length) {
    throw new Error("no configured provider can meet these requirements — " +
      "set a provider key in the environment (see intelligence/providers.mjs)");
  }
  const bus = new MessageBus();
  const started = Date.now();
  let calls = 0;
  const ask = async (agentId, user) => {
    calls++;
    return callModel({
      routeChain, env, fetchImpl, bus, agentId, maxTokens, timeoutMs,
      messages: [
        { role: "system", content: AGENT_PROMPTS[agentId] },
        { role: "user", content: user },
      ],
    });
  };

  // 1. Decomposition by ATMA-PLANNER.
  bus.post("ATMA-CORE", "ATMA-PLANNER", "delegate", { objective });
  const planReply = await ask("ATMA-PLANNER",
    `Decompose this objective into at most ${maxSubtasks} subtasks.\n` +
    `Objective: ${objective}\n` +
    `Available agents: ${AGENTS.map((a) => a.id).join(", ")} (not ATMA-PLANNER/ATMA-VERIFIER).\n` +
    (repoIndex ? `Repository intelligence is wired: engineering agents receive file:line evidence.\n` : "") +
    (research?.searchImpl ? `Live research is wired: ATMA-RESEARCH returns graded cited claims.\n` : "") +
    `Reply with ONLY a JSON array: [{"title":"...","agent":"ATMA-...","criteria":"how completion is evidenced","dependsOn":[indices]}]`);
  const plan = parseJson(planReply.content, []);
  if (!Array.isArray(plan) || !plan.length) {
    throw new Error("planner returned no usable decomposition");
  }
  const tasks = plan.slice(0, maxSubtasks).map((p) => {
    const agent = agentById(p.agent) && p.agent !== "ATMA-VERIFIER" ? p.agent : "ATMA-ANALYST";
    if (!canDelegate(agent, agentById(agent).maxTier) || agentById(agent).maxTier > 2) {
      throw new Error("delegation tier violation: " + agent);
    }
    return createTask({ title: String(p.title || "subtask"), agent, criteria: String(p.criteria || "") });
  });
  plan.slice(0, maxSubtasks).forEach((p, i) => {
    tasks[i].dependsOn = (Array.isArray(p.dependsOn) ? p.dependsOn : [])
      .filter((d) => Number.isInteger(d) && d >= 0 && d < tasks.length && d !== i)
      .map((d) => tasks[d].id);
  });
  bus.post("ATMA-PLANNER", "ATMA-CORE", "plan",
    { subtasks: tasks.map((t) => ({ id: t.id, title: t.title, agent: t.agent })) });

  // 2. Execute in dependency order; independent tasks in parallel.
  const outputs = new Map();
  const execute = async (task, feedback = "") => {
    // ATMA-RESEARCH runs the Phase 4 pipeline when search is wired:
    // graded claims with citations, contradictions preserved.
    if (task.agent === "ATMA-RESEARCH" && research?.searchImpl) {
      bus.post("ATMA-CORE", "ATMA-RESEARCH", "research", { task: task.id });
      const result = await researchObjective(task.title, {
        searchImpl: research.searchImpl,
        fetchImpl: research.fetchImpl || fetchImpl,
        askModel: async (prompt) => (await ask("ATMA-RESEARCH", prompt)).content,
        memory,
      });
      const output = formatCitations(result) ||
        "No cited claims survived validation.";
      outputs.set(task.id, output);
      bus.post("ATMA-RESEARCH", "ATMA-CORE", "research-result",
        { task: task.id, claims: result.claims.length,
          contradicted: result.contradicted, rejected: result.rejectedClaims });
      return output;
    }
    const context = memory
      ? memory.search(objective, { limit: 3 })
          .map((r) => `- ${r.subject}: ${JSON.stringify(r.value)}`).join("\n")
      : "";
    // Repository evidence grounding for engineering agents.
    let repoEvidence = "";
    if (repoIndex && REPO_AGENTS.has(task.agent)) {
      const hits = searchRepo(repoIndex, `${task.title} ${objective}`, { limit: 5 });
      if (hits.length) {
        repoEvidence = hits.map((h) =>
          `${h.path} (score ${h.score})\n` +
          h.snippets.map((s) => `  L${s.line}: ${s.text}`).join("\n")).join("\n");
        bus.post("ATMA-CORE", task.agent, "repo-evidence",
          { task: task.id, files: hits.map((h) => h.path) });
      }
    }
    const reply = await ask(task.agent,
      `Objective: ${objective}\nYour subtask: ${task.title}\n` +
      `Completion criteria: ${task.criteria}\n` +
      (context ? `Relevant memory:\n${context}\n` : "") +
      (repoEvidence
        ? `Repository evidence (cite file:line, do not invent code):\n${repoEvidence}\n`
        : "") +
      (task.agent === "ATMA-RESEARCH" && !research?.searchImpl
        ? `Note: live research is not wired for this run; label findings as unresearched.\n`
        : "") +
      (feedback ? `Verifier feedback to address: ${feedback}\n` : "") +
      `Produce the subtask result with evidence for the criteria.`);
    outputs.set(task.id, reply.content);
    return reply.content;
  };
  const verify = async (task) => {
    const reply = await ask("ATMA-VERIFIER",
      `Independently assess this subtask result.\nSubtask: ${task.title}\n` +
      `Criteria: ${task.criteria}\nResult:\n${outputs.get(task.id)}\n` +
      `Reply with ONLY JSON: {"verified":true|false,"issues":"..."}`);
    const verdict = parseJson(reply.content, { verified: false, issues: "unparseable verdict" });
    bus.post("ATMA-VERIFIER", "ATMA-CORE", "verdict",
      { task: task.id, verified: Boolean(verdict.verified), issues: verdict.issues || "" });
    return verdict;
  };

  let guard = 0;
  while (tasks.some((t) => ["proposed", "in_progress"].includes(t.state)) && guard++ < 20) {
    const ready = readyTasks(tasks);
    if (!ready.length) {
      // Remaining tasks are blocked by failed dependencies.
      for (const t of tasks.filter((x) => x.state === "proposed")) {
        transition(t, "failed");
        bus.post("ATMA-CORE", t.agent, "blocked", { task: t.id });
      }
      break;
    }
    await Promise.all(ready.map(async (id) => {
      const task = tasks.find((t) => t.id === id);
      bus.post("ATMA-CORE", task.agent, "delegate", { task: task.id, title: task.title });
      transition(task, "in_progress");
      try {
        await execute(task);
        transition(task, "completed", { evidence: outputs.get(task.id).slice(0, 500) });
        let verdict = await verify(task);
        if (!verdict.verified) {
          // One governed rework round, then final verdict.
          transition(task, "in_progress");
          await execute(task, verdict.issues || "verification failed");
          transition(task, "completed", { evidence: outputs.get(task.id).slice(0, 500) });
          verdict = await verify(task);
        }
        if (verdict.verified) {
          transition(task, "verified", { verifier: "ATMA-VERIFIER" });
        } else {
          transition(task, "in_progress");
          transition(task, "failed");
        }
      } catch (e) {
        if (task.state === "in_progress") transition(task, "failed");
        bus.post(task.agent, "ATMA-CORE", "failure",
          { task: task.id, error: String(e.message || e) });
      }
    }));
  }

  // 3. Synthesis from verified output; unverified labelled.
  const verified = tasks.filter((t) => t.state === "verified");
  const synthesisReply = await ask("ATMA-CORE",
    `Synthesise the final result for this objective from verified subtask output only.\n` +
    `Objective: ${objective}\n` +
    verified.map((t) => `## ${t.title} (${t.agent})\n${outputs.get(t.id)}`).join("\n") +
    (verified.length < tasks.length
      ? `\nNote: ${tasks.length - verified.length} subtask(s) did not verify; state that plainly.`
      : ""));
  const result = {
    objective,
    synthesis: synthesisReply.content,
    tasks: tasks.map((t) => ({
      id: t.id, title: t.title, agent: t.agent, state: t.state,
      output: outputs.get(t.id) || null,
    })),
    messages: bus.log,
    metrics: {
      modelCalls: calls, seconds: (Date.now() - started) / 1000,
      verified: verified.length, total: tasks.length,
      route: routeChain.map((r) => `${r.provider}/${r.model}`),
    },
  };
  if (memory) {
    memory.add({ type: "episodic", subject: "objective", predicate: objective.slice(0, 120),
      value: `${verified.length}/${tasks.length} subtasks verified`,
      source: "orchestrator", confidence: 0.9 });
  }
  return result;
}
