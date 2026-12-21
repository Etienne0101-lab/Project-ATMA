// ATMA Phase 6 — persistent execution: queues and workers.
//
// Jobs are durable (atomic JSON file store), prioritised,
// leased to workers with expiry (crashed workers' jobs are
// reclaimed), retried with backoff into a dead-letter state,
// and tier-gated: L0-L2 run autonomously, L3 waits in
// awaiting_approval until the operator approves. There is no
// L4. Checkpointing = the store is saved after every transition.
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";

let seq = 0;
const now = () => Date.now();

export class JobQueue {
  constructor({ storePath = null, leaseMs = 5 * 60_000 } = {}) {
    this.storePath = storePath;
    this.leaseMs = leaseMs;
    this.jobs = [];
    if (storePath && existsSync(storePath)) {
      this.jobs = JSON.parse(readFileSync(storePath, "utf8")).jobs || [];
      this.reclaimExpired();
    }
  }

  checkpoint() {
    if (!this.storePath) return;
    const tmp = this.storePath + ".tmp";
    writeFileSync(tmp, JSON.stringify({ jobs: this.jobs }, null, 2));
    renameSync(tmp, this.storePath); // atomic on same filesystem
  }

  enqueue({ type, payload = {}, tier = 1, priority = 0,
            runAt = now(), maxAttempts = 3, recurMs = null }) {
    if (!type) throw new Error("job type required");
    if (tier > 3) throw new Error("no L4: tier ceiling is L3");
    const job = {
      id: `job-${now()}-${seq++}`, type, payload, tier, priority,
      state: tier === 3 ? "awaiting_approval" : "queued",
      attempts: 0, maxAttempts, runAt, recurMs,
      lease: null, result: null, error: null,
      createdAt: now(), history: [{ at: now(), event: "enqueued" }],
    };
    this.jobs.push(job);
    this.checkpoint();
    return job;
  }

  approve(jobId, operator) {
    const job = this.#get(jobId);
    if (job.state !== "awaiting_approval") throw new Error("job is not awaiting approval");
    job.state = "queued";
    job.history.push({ at: now(), event: "approved", by: operator || "operator" });
    this.checkpoint();
    return job;
  }

  cancel(jobId) {
    const job = this.#get(jobId);
    if (["done", "dead"].includes(job.state)) throw new Error("job already finished");
    job.state = "cancelled";
    job.lease = null;
    job.history.push({ at: now(), event: "cancelled" });
    this.checkpoint();
    return job;
  }

  reclaimExpired() {
    let reclaimed = 0;
    for (const job of this.jobs) {
      if (job.state === "running" && job.lease && job.lease.expiresAt < now()) {
        job.state = "queued";
        job.lease = null;
        job.history.push({ at: now(), event: "lease-expired-reclaimed" });
        reclaimed++;
      }
    }
    if (reclaimed) this.checkpoint();
    return reclaimed;
  }

  claim(workerId) {
    this.reclaimExpired();
    const due = this.jobs
      .filter((j) => j.state === "queued" && j.runAt <= now())
      .sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt);
    const job = due[0];
    if (!job) return null;
    job.state = "running";
    job.attempts++;
    job.lease = { workerId, expiresAt: now() + this.leaseMs };
    job.history.push({ at: now(), event: "claimed", by: workerId, attempt: job.attempts });
    this.checkpoint();
    return job;
  }

  complete(jobId, result) {
    const job = this.#get(jobId);
    job.state = "done";
    job.result = result ?? null;
    job.lease = null;
    job.history.push({ at: now(), event: "done" });
    // Recurring jobs re-enqueue their next occurrence.
    if (job.recurMs) {
      this.enqueue({ type: job.type, payload: job.payload, tier: job.tier,
        priority: job.priority, maxAttempts: job.maxAttempts,
        recurMs: job.recurMs, runAt: now() + job.recurMs });
    }
    this.checkpoint();
    return job;
  }

  fail(jobId, error) {
    const job = this.#get(jobId);
    job.error = String(error?.message || error);
    job.lease = null;
    if (job.attempts >= job.maxAttempts) {
      job.state = "dead";
      job.history.push({ at: now(), event: "dead-letter", error: job.error });
    } else {
      job.state = "queued";
      job.runAt = now() + Math.min(60_000, 1000 * 2 ** job.attempts);
      job.history.push({ at: now(), event: "retry-scheduled", error: job.error });
    }
    this.checkpoint();
    return job;
  }

  stats() {
    const by = {};
    for (const j of this.jobs) by[j.state] = (by[j.state] || 0) + 1;
    return { total: this.jobs.length, byState: by };
  }

  #get(jobId) {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job) throw new Error("unknown job: " + jobId);
    return job;
  }
}

export class Worker {
  constructor(queue, handlers, { workerId = "worker-1", notify = null } = {}) {
    this.queue = queue;
    this.handlers = handlers;
    this.workerId = workerId;
    this.notify = notify; // async (event, job) => {} — operator notifications
    this.running = false;
  }

  async runOnce() {
    const job = this.queue.claim(this.workerId);
    if (!job) return null;
    const handler = this.handlers[job.type];
    try {
      if (!handler) throw new Error("no handler for job type: " + job.type);
      const result = await handler(job.payload, job);
      this.queue.complete(job.id, result);
      await this.notify?.("done", job);
      return { job, ok: true };
    } catch (e) {
      this.queue.fail(job.id, e);
      await this.notify?.(job.state === "dead" ? "dead" : "retry", job);
      return { job, ok: false, error: String(e.message || e) };
    }
  }

  async runLoop({ pollMs = 1000, maxJobs = Infinity } = {}) {
    this.running = true;
    let processed = 0;
    while (this.running && processed < maxJobs) {
      const r = await this.runOnce();
      if (r) processed++;
      else await new Promise((res) => setTimeout(res, pollMs));
    }
    return processed;
  }

  stop() { this.running = false; }
}

// Standard handlers wiring the earlier phases into execution.
// Dependencies are injected; missing ones fail the job loudly
// rather than simulating work.
export function standardHandlers({ runObjective, researchObjective,
                                   buildIndex, postureScan, deps = {} } = {}) {
  return {
    objective: async (p) => {
      if (!runObjective) throw new Error("objective handler not wired");
      const r = await runObjective(p.objective, deps);
      return { synthesis: r.synthesis, metrics: r.metrics };
    },
    research: async (p) => {
      if (!researchObjective) throw new Error("research handler not wired");
      const r = await researchObjective(p.objective, deps);
      return { claims: r.claims, contradicted: r.contradicted };
    },
    "repo-scan": async (p) => {
      if (!buildIndex || !postureScan) throw new Error("repo-scan handler not wired");
      const index = buildIndex(p.root);
      return { stats: index.stats, posture: postureScan(index).bySeverity };
    },
    "health-check": async (p) => {
      const r = await fetch(p.url);
      return { url: p.url, status: r.status, ok: r.ok };
    },
  };
}
