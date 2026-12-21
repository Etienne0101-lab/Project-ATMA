#!/usr/bin/env node
// Fetch one source with provenance (live).
//   node intelligence/research-cli.mjs https://example.com/page
import { fetchSource } from "./research.mjs";

const url = process.argv[2];
if (!url) {
  console.error("usage: node intelligence/research-cli.mjs <url>");
  process.exit(2);
}
try {
  const s = await fetchSource(url);
  console.log(JSON.stringify({
    url: s.url, title: s.title, bytes: s.bytes, hash: s.hash,
    fetchedAt: s.fetchedAt, textChars: s.text.length,
    preview: s.text.slice(0, 400),
  }, null, 2));
} catch (e) {
  console.error("fetch failed:", e.message);
  process.exit(1);
}
