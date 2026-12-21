// ATMA Phase 4 — research and multimodal intelligence.
//
// Research: sources are fetched with provenance (URL, fetch time,
// content hash), claims cite source indices, supporting and
// contradicting evidence are both preserved, and confidence is
// graded from independent-source count — contradictions are
// surfaced, never averaged away. A claim whose citations do not
// resolve is rejected, not softened.
//
// Multimodal: document text ingestion, image/audio metadata from
// file headers, and provider payload builders (image content
// parts, transcription request spec). No model is faked: payload
// builders produce the request; execution needs a configured
// provider key in the environment.
import { createHash } from "node:crypto";

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

export function extractText(html) {
  const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() || "";
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/\s+/g, " ").trim();
  return { title, text };
}

export async function fetchSource(url, { fetchImpl = fetch, maxBytes = 2_000_000 } = {}) {
  if (!/^https?:\/\//.test(url)) throw new Error("source URL must be http(s)");
  const r = await fetchImpl(url, { headers: { "User-Agent": "ATMA-Research/2.0" } });
  if (!r.ok) throw new Error(`fetch ${url} -> HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > maxBytes) throw new Error(`source exceeds ${maxBytes} bytes`);
  const contentType = r.headers?.get?.("content-type") || "";
  const raw = buf.toString("utf8");
  const { title, text } = contentType.includes("html") || raw.trimStart().startsWith("<")
    ? extractText(raw) : { title: "", text: raw.replace(/\s+/g, " ").trim() };
  return {
    url, title, text, bytes: buf.length,
    hash: sha256(buf), fetchedAt: new Date().toISOString(),
    contentType,
  };
}

// Evidence grading: independent supporting sources raise
// confidence; any contradicting source caps it and is reported.
export function gradeClaim(claim) {
  const supports = claim.evidence.filter((e) => e.stance === "supports");
  const contradicts = claim.evidence.filter((e) => e.stance === "contradicts");
  const independent = new Set(supports.map((e) => new URL(e.url).hostname)).size;
  let confidence = Math.min(0.95, 0.4 + 0.2 * independent);
  if (contradicts.length) confidence = Math.min(confidence, 0.5);
  if (!supports.length) confidence = 0;
  return {
    ...claim, confidence,
    independentSources: independent,
    contradicted: contradicts.length > 0,
  };
}

function parseJson(text, fallback = null) {
  try { return JSON.parse(text); } catch { /* fenced */ }
  const m = String(text).match(/\[[\s\S]*\]|\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* fall through */ } }
  return fallback;
}

// Full pipeline. searchImpl(query) -> [{url,title}] and
// askModel(prompt) -> text are injected: search may be a provider
// API, the gateway, or a stub in tests. Claims must cite fetched
// source indices; unresolvable citations reject the claim.
export async function researchObjective(objective, {
  searchImpl, askModel, fetchImpl = fetch, maxSources = 5, memory = null,
} = {}) {
  if (!searchImpl || !askModel) {
    throw new Error("researchObjective needs searchImpl and askModel — no simulated research");
  }
  const found = (await searchImpl(objective)).slice(0, maxSources);
  const sources = [];
  for (const f of found) {
    try { sources.push(await fetchSource(f.url, { fetchImpl })); }
    catch (e) { sources.push({ url: f.url, error: String(e.message || e) }); }
  }
  const usable = sources.filter((s) => s.text);
  if (!usable.length) throw new Error("no usable sources fetched");
  const prompt =
    `Research objective: ${objective}\n` +
    usable.map((s, i) => `[${i}] ${s.title || s.url}\n${s.text.slice(0, 3000)}`).join("\n\n") +
    `\nReply with ONLY a JSON array of claims: ` +
    `[{"claim":"...","evidence":[{"source":0,"stance":"supports|contradicts","quote":"short exact quote"}]}] ` +
    `Cite only the numbered sources above. Include contradicting evidence where it exists.`;
  const raw = parseJson(await askModel(prompt), []);
  const claims = [];
  const rejected = [];
  for (const c of Array.isArray(raw) ? raw : []) {
    const evidence = (c.evidence || [])
      .filter((e) => usable[e.source])
      .map((e) => ({
        url: usable[e.source].url,
        stance: e.stance === "contradicts" ? "contradicts" : "supports",
        quote: String(e.quote || "").slice(0, 300),
      }));
    if (!c.claim || !evidence.length) { rejected.push(c); continue; }
    claims.push(gradeClaim({ claim: String(c.claim), evidence }));
  }
  const result = {
    objective,
    sources: sources.map(({ text, ...s }) => ({ ...s, textChars: text?.length || 0 })),
    claims, rejectedClaims: rejected.length,
    contradicted: claims.filter((c) => c.contradicted).length,
  };
  if (memory) {
    for (const c of claims) {
      memory.add({ type: "semantic", subject: objective.slice(0, 80),
        predicate: "claim", value: c.claim, source: "research",
        confidence: c.confidence });
    }
  }
  return result;
}

export function formatCitations(result) {
  return result.claims.map((c) =>
    `- ${c.claim} (confidence ${c.confidence.toFixed(2)}` +
    `${c.contradicted ? ", CONTRADICTED" : ""})\n` +
    c.evidence.map((e) => `  ${e.stance}: ${e.url}${e.quote ? ` — "${e.quote}"` : ""}`).join("\n")
  ).join("\n");
}

// --- Multimodal ingestion -------------------------------------

export function ingestDocument(name, content) {
  const ext = name.split(".").pop().toLowerCase();
  if (["txt", "md"].includes(ext)) {
    return { name, kind: "text", text: content, hash: sha256(Buffer.from(content)) };
  }
  if (ext === "csv") {
    const rows = content.trim().split("\n").map((r) => r.split(","));
    return { name, kind: "table", columns: rows[0], rowCount: rows.length - 1,
             rows: rows.slice(1), hash: sha256(Buffer.from(content)) };
  }
  if (ext === "json") {
    return { name, kind: "json", data: JSON.parse(content),
             hash: sha256(Buffer.from(content)) };
  }
  throw new Error(`unsupported document type: .${ext} (pdf/binary extraction not claimed)`);
}

export function imageMetadata(buf) {
  const hash = sha256(buf);
  if (buf.length > 24 && buf.toString("ascii", 1, 4) === "PNG") {
    return { format: "png", width: buf.readUInt32BE(16), height: buf.readUInt32BE(20),
             bytes: buf.length, hash };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker >= 0xc0 && marker <= 0xc3) {
        return { format: "jpeg", height: buf.readUInt16BE(i + 5),
                 width: buf.readUInt16BE(i + 7), bytes: buf.length, hash };
      }
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  throw new Error("unsupported image format (png/jpeg headers only)");
}

export function audioMetadata(buf) {
  if (buf.length > 44 && buf.toString("ascii", 0, 4) === "RIFF"
      && buf.toString("ascii", 8, 12) === "WAVE") {
    const channels = buf.readUInt16LE(22);
    const sampleRate = buf.readUInt32LE(24);
    const bitsPerSample = buf.readUInt16LE(34);
    const dataBytes = buf.readUInt32LE(40);
    const seconds = dataBytes / (sampleRate * channels * (bitsPerSample / 8));
    return { format: "wav", channels, sampleRate, bitsPerSample,
             seconds: Number(seconds.toFixed(2)), bytes: buf.length, hash: sha256(buf) };
  }
  throw new Error("unsupported audio format (wav header only; mp3/ogg not claimed)");
}

// OpenAI-compatible vision content part. Size-capped; the caller
// sends it through the router/gateway with a configured key.
export function imageContentPart(buf, { maxBytes = 4_000_000 } = {}) {
  if (buf.length > maxBytes) throw new Error(`image exceeds ${maxBytes} bytes`);
  const meta = imageMetadata(buf);
  const mime = meta.format === "png" ? "image/png" : "image/jpeg";
  return { type: "image_url",
           image_url: { url: `data:${mime};base64,${buf.toString("base64")}` },
           _meta: meta };
}

export function transcriptionRequest({ baseUrl, model = "whisper-1" } = {}) {
  if (!baseUrl) throw new Error("baseUrl required");
  return {
    method: "POST", url: baseUrl.replace(/\/$/, "") + "/audio/transcriptions",
    formFields: { file: "<audio bytes>", model },
    auth: "Bearer <provider key from environment>",
    note: "spec only — execution requires a configured provider key",
  };
}
