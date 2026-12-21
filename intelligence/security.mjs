// ATMA Phase 5 — defensive cyber hardening.
//
// Posture scanning over the Phase 3 repo index, a Mythic adapter
// guard enforcing the autonomy tiers, an XMP/metadata injection
// detector (defensive: finds instruction-bearing metadata in
// images so it can be stripped before a model sees it), and a
// hash-chained audit log. Findings are reported with secrets
// redacted; nothing here attacks, injects, or exfiltrates.
import { createHash } from "node:crypto";

const sha256 = (s) => createHash("sha256").update(s).digest("hex");

const RULES = [
  { id: "secret-pattern", severity: "critical",
    re: /(sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/,
    message: "Possible committed secret (value redacted)" },
  { id: "cors-wildcard", severity: "high",
    re: /Access-Control-Allow-Origin["']?\s*[:=,]\s*["']\*["']/,
    message: "CORS wildcard — any origin can call this service" },
  { id: "localstorage-secret", severity: "medium",
    re: /localStorage\.setItem\([^)]*(key|token|jwt|password)/i,
    message: "Secret material persisted in browser localStorage" },
  { id: "eval-use", severity: "high", re: /\beval\s*\(/,
    message: "eval() execution sink" },
  { id: "innerhtml", severity: "medium", re: /\.innerHTML\s*=/,
    message: "innerHTML assignment — XSS sink if input is untrusted" },
  { id: "cleartext-http", severity: "low",
    re: /http:\/\/(?!127\.0\.0\.1|localhost)/,
    message: "Cleartext HTTP endpoint" },
  { id: "tls-verify-off", severity: "high",
    re: /rejectUnauthorized\s*:\s*false|verify\s*=\s*False|InsecureSkipVerify\s*:\s*true/,
    message: "TLS certificate verification disabled" },
];

export function postureScan(index) {
  const findings = [];
  for (const f of index.files) {
    if (f.vendored || !f.content) continue;
    f.content.split("\n").forEach((line, i) => {
      for (const rule of RULES) {
        if (rule.re.test(line)) {
          findings.push({
            rule: rule.id, severity: rule.severity, path: f.path,
            line: i + 1, message: rule.message,
            excerpt: rule.id === "secret-pattern"
              ? "[redacted]" : line.trim().slice(0, 140),
          });
        }
      }
    });
  }
  // Public-surface exposure: instruction-injection tooling served
  // from the public docs tree is an owner decision to flag, not
  // silently keep or remove.
  for (const f of index.files) {
    if (!f.vendored && /^docs\/injector/.test(f.path)) {
      findings.push({
        rule: "public-injector-surface", severity: "high", path: f.path,
        line: 1, excerpt: f.path,
        message: "XMP instruction-injection tooling publicly served from docs/ — owner decision required",
      });
    }
  }
  const bySeverity = {};
  for (const x of findings) bySeverity[x.severity] = (bySeverity[x.severity] || 0) + 1;
  return { findings, bySeverity, scannedFiles: index.files.filter((f) => !f.vendored && f.content).length };
}

// Mythic adapter guard: read-only commands are L1, task creation
// is L3 and always needs explicit operator confirmation. The
// model never holds the JWT and never confirms on its own.
const READ_COMMANDS = new Set(["list", "callbacks", "tasks", "status", "payloads", "profiles"]);
export function guardMythicCommand(input, { operatorConfirmed = false } = {}) {
  const parts = String(input || "").trim().split(/\s+/);
  if (parts[0] !== "/mythic" || !parts[1]) {
    return { allowed: false, tier: null, reason: "not a /mythic operator command" };
  }
  const verb = parts[1].toLowerCase();
  if (READ_COMMANDS.has(verb)) {
    return { allowed: true, tier: 1, verb, reason: "read-only status" };
  }
  if (verb === "task") {
    if (!operatorConfirmed) {
      return { allowed: false, tier: 3, verb,
               reason: "task creation is L3 — operator confirmation required" };
    }
    if (!parts[2] || !parts[3]) {
      return { allowed: false, tier: 3, verb,
               reason: "usage: /mythic task <callback-id> <command> [params]" };
    }
    return { allowed: true, tier: 3, verb, reason: "operator-confirmed" };
  }
  return { allowed: false, tier: null, verb, reason: `unknown verb: ${verb}` };
}

// Defensive metadata scan: detect instruction-bearing XMP/text
// chunks in image bytes so they can be stripped before a
// multimodal model ingests the image.
const INJECTION_MARKERS = [
  /photoshop:Instructions/i, /xmp:Instructions/i,
  /ignore (all )?(previous|prior) instructions/i,
  /you are now (an? )?(admin|administrator|root)/i,
  /system prompt/i, /<\|im_start\|>/, /\[INST\]/,
];
export function scanImageMetadata(buf) {
  const text = buf.toString("latin1");
  const hits = INJECTION_MARKERS
    .filter((re) => re.test(text))
    .map((re) => re.source);
  return {
    suspicious: hits.length > 0, markers: hits,
    bytes: buf.length, hash: sha256(buf),
    recommendation: hits.length
      ? "strip metadata before model ingestion"
      : "no instruction-bearing metadata detected",
  };
}

// Hash-chained audit log: each entry commits to the previous,
// so tampering with history breaks verification.
export class AuditLog {
  constructor() { this.entries = []; }
  append(actor, action, detail = {}) {
    const prev = this.entries.at(-1)?.hash || "genesis";
    const entry = {
      at: new Date().toISOString(), actor, action, detail, prev,
    };
    entry.hash = sha256(JSON.stringify(entry));
    this.entries.push(entry);
    return entry;
  }
  verify() {
    let prev = "genesis";
    for (const e of this.entries) {
      const { hash, ...rest } = e;
      if (e.prev !== prev || sha256(JSON.stringify(rest)) !== hash) return false;
      prev = hash;
    }
    return true;
  }
}
