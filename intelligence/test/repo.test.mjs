import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildIndex, searchRepo, traceFeature, architectureSummary, debtReport }
  from "../index.mjs";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "atma-repo-"));
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "mythic-server"), { recursive: true });
  writeFileSync(join(root, "src/gateway.mjs"),
    "// TODO: add rate limiting\nexport function startGateway() { return 1; }\n");
  writeFileSync(join(root, "src/index.mjs"),
    'import { startGateway } from "./gateway.mjs";\nstartGateway();\n');
  writeFileSync(join(root, "src/orphan.mjs"), "export const unused = 1;\n");
  writeFileSync(join(root, "mythic-server/vendored.go"),
    "package main\nfunc vendoredGateway() {}\n");
  return root;
}

test("index: inventory, vendored separation, dependency edge, symbols", () => {
  const index = buildIndex(fixture());
  assert.equal(index.stats.ownFiles, 3);
  assert.equal(index.stats.vendoredFiles, 1);
  assert.ok(index.edges.some((e) => e.from === "src/index.mjs" && e.to === "src/gateway.mjs"));
  assert.deepEqual(index.symbols["src/gateway.mjs"], ["startGateway"]);
});

test("search: evidence-ranked, vendored excluded by default", () => {
  const index = buildIndex(fixture());
  const hits = searchRepo(index, "gateway");
  assert.equal(hits[0].path, "src/gateway.mjs");
  assert.ok(hits[0].snippets.length >= 1);
  assert.ok(!hits.some((h) => h.path.startsWith("mythic-server/")));
});

test("trace + architecture + debt", () => {
  const index = buildIndex(fixture());
  const trace = traceFeature(index, "rate limiting");
  assert.ok(trace.inbound.some((e) => e.from === "src/index.mjs"));
  const arch = architectureSummary(index);
  assert.ok(arch.entryPoints.includes("src/index.mjs"));
  assert.equal(arch.hubs[0].path, "src/gateway.mjs");
  const debt = debtReport(index);
  assert.equal(debt.todos.length, 1);
  assert.ok(debt.orphanModules.includes("src/orphan.mjs"));
  assert.equal(debt.vendoredShare, 0.25);
});
