// ATMA Phase 3 — repository intelligence.
//
// Ingests a repository tree and answers from source evidence:
// file inventory, language/module map, import dependency graph,
// symbol index, feature tracing, and a technical-debt report.
// Read-only by design: it proposes, it never edits. Vendored
// trees are inventoried separately so they cannot drown the
// project's own architecture.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, extname, dirname, basename, relative } from "node:path";

const LANG = {
  ".js": "javascript", ".mjs": "javascript", ".cjs": "javascript",
  ".ts": "typescript", ".tsx": "typescript", ".jsx": "javascript",
  ".py": "python", ".go": "go", ".kt": "kotlin", ".java": "java",
  ".html": "html", ".css": "css", ".md": "markdown", ".json": "json",
  ".yml": "yaml", ".yaml": "yaml", ".sh": "shell", ".toml": "toml",
};
const SKIP_DIRS = new Set([".git", "node_modules", "__pycache__", ".gradle", "build", "dist"]);
const MAX_CONTENT = 256 * 1024;

function walk(root, dir, out, vendoredRoots) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(root, join(dir, entry.name), out, vendoredRoots);
      continue;
    }
    if (!entry.isFile()) continue;
    const abs = join(dir, entry.name);
    const rel = relative(root, abs);
    const size = statSync(abs).size;
    const ext = extname(entry.name).toLowerCase();
    const file = {
      path: rel, size, ext, lang: LANG[ext] || "other",
      vendored: vendoredRoots.some((v) => rel === v || rel.startsWith(v + "/")),
      lines: 0, content: null,
    };
    if (size <= MAX_CONTENT && LANG[ext]) {
      try {
        file.content = readFileSync(abs, "utf8");
        file.lines = file.content.split("\n").length;
      } catch { /* unreadable/binary: inventory only */ }
    }
    out.push(file);
  }
}

function parseImports(file) {
  if (!file.content) return [];
  const found = [];
  const patterns = {
    javascript: [/(?:import|export)[^"']*from\s*["']([^"']+)["']/g,
                 /import\s*["']([^"']+)["']/g, /require\(\s*["']([^"']+)["']\s*\)/g],
    typescript: [/(?:import|export)[^"']*from\s*["']([^"']+)["']/g,
                 /require\(\s*["']([^"']+)["']\s*\)/g],
    python: [/^\s*from\s+([\w.]+)\s+import/gm, /^\s*import\s+([\w.]+)/gm],
    go: [/^\s*"([\w./-]+)"/gm],
    html: [/(?:src|href)=["']([^"']+)["']/g],
  }[file.lang] || [];
  for (const re of patterns) {
    for (const m of file.content.matchAll(re)) found.push(m[1]);
  }
  return [...new Set(found)];
}

function parseSymbols(file) {
  if (!file.content) return [];
  const patterns = [
    /(?:export\s+)?(?:async\s+)?function\s+(\w+)/g,
    /(?:export\s+)?class\s+(\w+)/g,
    /^\s*(?:async\s+)?def\s+(\w+)/gm,
    /^func\s+(?:\([^)]*\)\s*)?(\w+)/gm,
    /(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?\(/g,
  ];
  const symbols = [];
  for (const re of patterns) {
    for (const m of file.content.matchAll(re)) symbols.push(m[1]);
  }
  return [...new Set(symbols)];
}

function resolveImport(fromPath, spec, paths) {
  if (!spec.startsWith(".")) return null; // external package
  const base = join(dirname(fromPath), spec);
  for (const cand of [base, base + ".mjs", base + ".js", base + ".ts",
                      base + ".py", base + ".json", join(base, "index.mjs"),
                      join(base, "index.js")]) {
    if (paths.has(cand)) return cand;
  }
  return null;
}

export function buildIndex(root, { vendoredRoots = ["mythic-server", "vendor"] } = {}) {
  const files = [];
  walk(root, root, files, vendoredRoots);
  const paths = new Set(files.map((f) => f.path));
  const edges = [];
  const symbols = {};
  const todos = [];
  for (const f of files) {
    for (const spec of parseImports(f)) {
      const to = resolveImport(f.path, spec, paths);
      edges.push({ from: f.path, spec, to, external: !spec.startsWith(".") });
    }
    const syms = parseSymbols(f);
    if (syms.length) symbols[f.path] = syms;
    if (f.content) {
      f.content.split("\n").forEach((line, i) => {
        if (/\b(TODO|FIXME|XXX|HACK)\b/.test(line)) {
          todos.push({ path: f.path, line: i + 1, text: line.trim().slice(0, 160) });
        }
      });
    }
  }
  const own = files.filter((f) => !f.vendored);
  const byLang = {}, byDir = {};
  for (const f of own) {
    byLang[f.lang] = (byLang[f.lang] || 0) + 1;
    const top = f.path.split("/")[0];
    byDir[top] = (byDir[top] || 0) + 1;
  }
  return {
    root, files, edges, symbols, todos,
    stats: {
      totalFiles: files.length, ownFiles: own.length,
      vendoredFiles: files.length - own.length,
      totalBytes: files.reduce((a, f) => a + f.size, 0),
      ownLines: own.reduce((a, f) => a + f.lines, 0),
      byLang, byDir,
      internalEdges: edges.filter((e) => e.to).length,
      externalDeps: [...new Set(edges.filter((e) => e.external).map((e) => e.spec))],
    },
  };
}

// Evidence search: ranked files with line-level snippets. Path and
// symbol matches outrank body matches; vendored files excluded
// unless explicitly requested.
export function searchRepo(index, query, { limit = 10, includeVendored = false } = {}) {
  const terms = query.toLowerCase().split(/\W+/).filter((t) => t.length > 2);
  if (!terms.length) return [];
  const results = [];
  for (const f of index.files) {
    if (f.vendored && !includeVendored) continue;
    let score = 0;
    const snippets = [];
    for (const term of terms) {
      if (f.path.toLowerCase().includes(term)) score += 5;
      if ((index.symbols[f.path] || []).some((s) => s.toLowerCase().includes(term))) score += 4;
    }
    if (f.content) {
      f.content.split("\n").forEach((line, i) => {
        const lower = line.toLowerCase();
        const hits = terms.filter((t) => lower.includes(t)).length;
        if (hits) {
          score += hits;
          if (snippets.length < 3) snippets.push({ line: i + 1, text: line.trim().slice(0, 160) });
        }
      });
    }
    if (score) results.push({ path: f.path, score, snippets });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function traceFeature(index, term) {
  const hits = searchRepo(index, term, { limit: 20 });
  const hitPaths = new Set(hits.map((h) => h.path));
  return {
    term, files: hits,
    inbound: index.edges.filter((e) => e.to && hitPaths.has(e.to) && !hitPaths.has(e.from)),
    outbound: index.edges.filter((e) => hitPaths.has(e.from) && e.to),
    symbols: Object.fromEntries([...hitPaths]
      .filter((p) => index.symbols[p]).map((p) => [p, index.symbols[p]])),
  };
}

export function architectureSummary(index) {
  const importedBy = {};
  const vendored = new Set(index.files.filter((f) => f.vendored).map((f) => f.path));
  for (const e of index.edges) {
    if (e.to && !vendored.has(e.to)) importedBy[e.to] = (importedBy[e.to] || 0) + 1;
  }
  const hubs = Object.entries(importedBy).sort((a, b) => b[1] - a[1]).slice(0, 10)
    .map(([path, importers]) => ({ path, importers }));
  const entryPoints = index.files
    .filter((f) => !f.vendored && /(^|\/)(index|main|app)[\w-]*\.(mjs|js|ts|py|html)$/.test(f.path))
    .map((f) => f.path);
  return { stats: index.stats, hubs, entryPoints };
}

export function debtReport(index) {
  const own = index.files.filter((f) => !f.vendored);
  const largest = [...own].sort((a, b) => b.lines - a.lines).slice(0, 10)
    .map((f) => ({ path: f.path, lines: f.lines, size: f.size }));
  const byBase = {};
  for (const f of own) (byBase[basename(f.path)] ||= []).push(f.path);
  const duplicateBasenames = Object.entries(byBase)
    .filter(([, ps]) => ps.length > 1 && ps.some((p) => /\.(js|mjs|py|html)$/.test(p)))
    .map(([name, paths]) => ({ name, paths }));
  const imported = new Set(index.edges.map((e) => e.to).filter(Boolean));
  const orphanModules = own
    .filter((f) => /\.(mjs|js|ts)$/.test(f.path) && !imported.has(f.path)
      && !/(index|main|app|test|run|cli)/.test(basename(f.path)))
    .map((f) => f.path);
  return {
    todos: index.todos.filter((t) => !index.files.find((f) => f.path === t.path)?.vendored),
    largest, duplicateBasenames, orphanModules,
    vendoredShare: index.stats.totalFiles
      ? index.stats.vendoredFiles / index.stats.totalFiles : 0,
  };
}
