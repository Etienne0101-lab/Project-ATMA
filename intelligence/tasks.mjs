// ATMA task engine core — decomposition + evidence-gated states.
// States: proposed -> in_progress -> completed -> verified, or
// failed from any active state. Completed requires evidence;
// verified requires an independent verifier. A model answer alone
// completes nothing.
export const TASK_STATES = ["proposed", "in_progress", "completed", "failed", "verified"];

const TRANSITIONS = {
  proposed: ["in_progress", "failed"],
  in_progress: ["completed", "failed"],
  completed: ["verified", "in_progress"], // rework if verification fails
  failed: ["proposed"],                   // recovery re-proposes
  verified: [],
};

let seq = 0;
export function createTask({ title, agent = "ATMA-CORE", dependsOn = [], criteria = "" }) {
  if (!title) throw new Error("task title required");
  return {
    id: "task-" + (++seq), title, agent, dependsOn, criteria,
    state: "proposed", evidence: [], history: [{ state: "proposed", at: Date.now() }],
  };
}

export function transition(task, next, { evidence = null, verifier = null } = {}) {
  if (!TRANSITIONS[task.state].includes(next)) {
    throw new Error(`invalid transition ${task.state} -> ${next}`);
  }
  if (next === "completed" && !evidence) {
    throw new Error("completed requires evidence");
  }
  if (next === "verified") {
    if (!verifier) throw new Error("verified requires an independent verifier");
    if (verifier === task.agent) throw new Error("agent cannot verify its own task");
  }
  if (evidence) task.evidence.push(evidence);
  task.state = next;
  task.history.push({ state: next, at: Date.now(), verifier });
  return task;
}

/** Validate a decomposition: known deps, acyclic. Returns ready task ids. */
export function readyTasks(tasks) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const t of tasks) {
    for (const d of t.dependsOn) {
      if (!byId.has(d)) throw new Error(`unknown dependency ${d} for ${t.id}`);
    }
  }
  // Cycle check via DFS colouring.
  const colour = new Map();
  const visit = (id) => {
    if (colour.get(id) === "grey") throw new Error("dependency cycle at " + id);
    if (colour.get(id) === "black") return;
    colour.set(id, "grey");
    for (const d of byId.get(id).dependsOn) visit(d);
    colour.set(id, "black");
  };
  tasks.forEach((t) => visit(t.id));
  return tasks
    .filter((t) => t.state === "proposed" &&
      t.dependsOn.every((d) => ["completed", "verified"].includes(byId.get(d).state)))
    .map((t) => t.id);
}
