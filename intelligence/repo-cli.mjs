#!/usr/bin/env node
// Repository intelligence CLI (read-only).
//   node intelligence/repo-cli.mjs <repo-root>            architecture + debt report
//   node intelligence/repo-cli.mjs <repo-root> <query...> evidence search
import { buildIndex, searchRepo, architectureSummary, debtReport } from "./repo.mjs";

const [root, ...query] = process.argv.slice(2);
if (!root) {
  console.error("usage: node intelligence/repo-cli.mjs <repo-root> [search terms...]");
  process.exit(2);
}
const index = buildIndex(root);
if (query.length) {
  for (const hit of searchRepo(index, query.join(" "))) {
    console.log(`${hit.path}  (score ${hit.score})`);
    for (const s of hit.snippets) console.log(`  L${s.line}: ${s.text}`);
  }
} else {
  const arch = architectureSummary(index);
  const debt = debtReport(index);
  console.log(JSON.stringify({
    stats: arch.stats, hubs: arch.hubs, entryPoints: arch.entryPoints,
    debt: {
      todoCount: debt.todos.length, largest: debt.largest.slice(0, 5),
      duplicateBasenames: debt.duplicateBasenames,
      orphanModules: debt.orphanModules.slice(0, 10),
      vendoredShare: Number(debt.vendoredShare.toFixed(3)),
    },
  }, null, 2));
}
