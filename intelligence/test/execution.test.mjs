import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JobQueue, Worker } from "../index.mjs";

test("queue: priority order, completion, stats", async () => {
  const q = new JobQueue();
  q.enqueue({ type: "a", priority: 0 });
  const hi = q.enqueue({ type: "b", priority: 10 });
  const worker = new Worker(q, { a: async () => "A", b: async () => "B" });
  const first = await worker.runOnce();
  assert.equal(first.job.id, hi.id);
  await worker.runOnce();
  assert.deepEqual(q.stats().byState, { done: 2 });
});

test("tier gate: L3 waits for approval, L4 rejected", async () => {
  const q = new JobQueue();
  const job = q.enqueue({ type: "task", tier: 3 });
  assert.equal(job.state, "awaiting_approval");
  const worker = new Worker(q, { task: async () => "ran" });
  assert.equal(await worker.runOnce(), null); // not claimable
  q.approve(job.id, "stephen");
  const r = await worker.runOnce();
  assert.equal(r.ok, true);
  assert.throws(() => q.enqueue({ type: "x", tier: 4 }), /no L4/);
});

test("retry with backoff then dead-letter", async () => {
  const q = new JobQueue();
  const job = q.enqueue({ type: "flaky", maxAttempts: 2 });
  const worker = new Worker(q, { flaky: async () => { throw new Error("boom"); } });
  await worker.runOnce();
  assert.equal(job.state, "queued");
  assert.ok(job.runAt > Date.now()); // backoff
  job.runAt = Date.now() - 1; // fast-forward for test
  await worker.runOnce();
  assert.equal(job.state, "dead");
  assert.equal(job.error, "boom");
});

test("lease expiry reclaims crashed worker jobs; persistence roundtrip", async () => {
  const store = join(mkdtempSync(join(tmpdir(), "atma-q-")), "queue.json");
  const q = new JobQueue({ storePath: store, leaseMs: 10 });
  const job = q.enqueue({ type: "a" });
  q.claim("worker-crashed");
  assert.equal(job.state, "running");
  await new Promise((r) => setTimeout(r, 20));
  const reopened = new JobQueue({ storePath: store }); // checkpoint survived
  assert.equal(reopened.jobs[0].state, "queued"); // reclaimed on open
  const worker = new Worker(reopened, { a: async () => 42 });
  const r = await worker.runOnce();
  assert.equal(r.job.result, 42);
});

test("recurring jobs re-enqueue; unknown type dead-letters", async () => {
  const q = new JobQueue();
  q.enqueue({ type: "health-check", recurMs: 60_000 });
  q.enqueue({ type: "mystery", maxAttempts: 1 });
  const worker = new Worker(q, { "health-check": async () => ({ ok: true }) });
  await worker.runOnce();
  await worker.runOnce();
  const states = q.jobs.map((j) => `${j.type}:${j.state}`).sort();
  assert.deepEqual(states,
    ["health-check:done", "health-check:queued", "mystery:dead"]);
});
