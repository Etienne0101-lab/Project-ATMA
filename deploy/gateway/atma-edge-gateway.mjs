// ATMA edge gateway — deployable AI plane for SnapDeploy / Oracle / Docker.
//
// Why this exists next to agent/atma-gateway.mjs:
//   The original gateway binds 127.0.0.1 only and its Groq /v1/* routes
//   have no gateway-token check. That is fine on a private host behind
//   Tailscale Serve. It is NOT safe as a public SnapDeploy container
//   holding a server-side AI key: anyone who found the URL could spend
//   the key. This gateway is the public-safe version.
//
// Safeguards (all on by default):
//   - Every route except GET /healthz requires x-atma-token, compared
//     in constant time. No token configured = AI/Mythic routes refuse.
//   - The AI model is pinned server-side (ATMA_AI_MODEL). A client
//     cannot switch to a pricier model by editing the request.
//   - Request body cap, max_tokens cap, per-IP rate limit, upstream
//     timeout. CORS is an allowlist (ATMA_CORS_ORIGINS), not "*".
//   - Mythic proxy is OFF unless ATMA_ENABLE_MYTHIC_PROXY=1. On a
//     public SnapDeploy container leave it OFF and run AI only; run
//     the Mythic proxy only where Mythic itself is private (the same
//     Oracle VM / tailnet), never as a public relay to a C2 server.
//   - The operator JWT is forwarded, never stored or logged. API keys
//     are read from the environment only and never logged or returned.
//   - Autonomy boundary: this gateway can stream chat and (if enabled)
//     forward operator-authenticated Mythic GraphQL. It contains no
//     scheduler, no task creation of its own, and no payload logic.
//     Autonomous work stays in GitHub Actions (health/briefings);
//     Mythic tasking stays operator-typed and operator-confirmed.
//
// Env:
//   PORT / ATMA_GATEWAY_PORT   listen port (SnapDeploy sets PORT)
//   ATMA_BIND                  127.0.0.1 (default) | 0.0.0.0 (container)
//   ATMA_GATEWAY_TOKEN         required shared secret for callers
//   ATMA_AI_BASE_URL           OpenAI-compatible base, e.g.
//                              https://integrate.api.nvidia.com/v1
//                              https://api.ollama.com/v1
//                              https://api.featherless.ai/v1
//                              https://api.groq.com/openai/v1
//   ATMA_AI_API_KEY            provider key (server-side only)
//   ATMA_AI_MODEL              pinned model id for that provider
//   ATMA_CORS_ORIGINS          comma list, default Pages origin only
//   ATMA_ENABLE_MYTHIC_PROXY   "1" to enable /mythic/* (private only)
//   MYTHIC_URL                 e.g. https://127.0.0.1:7443 (same VM)
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";

const port = Number(process.env.PORT || process.env.ATMA_GATEWAY_PORT || 8787);
const bind = process.env.ATMA_BIND || "127.0.0.1";
const token = process.env.ATMA_GATEWAY_TOKEN || "";
const aiBase = (process.env.ATMA_AI_BASE_URL || "").replace(/\/$/, "");
const aiKey = process.env.ATMA_AI_API_KEY || "";
const aiModel = process.env.ATMA_AI_MODEL || "";
const mythicEnabled = process.env.ATMA_ENABLE_MYTHIC_PROXY === "1";
const mythicUrl = (process.env.MYTHIC_URL || "https://127.0.0.1:7443").replace(/\/$/, "");
const corsOrigins = (process.env.ATMA_CORS_ORIGINS ||
  "https://etienne0101-lab.github.io").split(",").map((s) => s.trim()).filter(Boolean);
const MAX_BODY = 64 * 1024;
const MAX_TOKENS = 2000;
const RATE_LIMIT = 30; // requests per minute per IP
const hits = new Map();

function authed(req) {
  const presented = req.headers["x-atma-token"] || "";
  if (!token || presented.length !== token.length) return false;
  return timingSafeEqual(Buffer.from(presented), Buffer.from(token));
}
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > RATE_LIMIT;
}
async function readBody(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > MAX_BODY) throw new Error("body_too_large");
  }
  return body;
}

const server = createServer(async (req, res) => {
  const origin = req.headers.origin || "";
  const cors = corsOrigins.includes(origin) ? origin : corsOrigins[0];
  const send = (code, obj) => {
    res.writeHead(code, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": cors,
      "Access-Control-Allow-Headers": "content-type,authorization,x-atma-token",
      "Vary": "Origin",
    });
    res.end(JSON.stringify(obj));
  };
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": cors,
      "Access-Control-Allow-Headers": "content-type,authorization,x-atma-token",
      "Vary": "Origin",
    });
    return res.end();
  }
  if (req.url === "/healthz") return send(200, { ok: true });
  if (!authed(req)) return send(401, { error: "invalid or missing gateway token" });
  if (rateLimited(req.socket.remoteAddress || "unknown")) {
    return send(429, { error: "rate limited" });
  }
  if (req.url === "/gateway/status") {
    // No URLs, no model key material, no provider secrets here.
    return send(200, {
      ok: true,
      ai_configured: Boolean(aiBase && aiKey && aiModel),
      ai_model: aiModel || null,
      mythic_proxy: mythicEnabled,
    });
  }
  try {
    if (req.url === "/v1/chat/completions" && req.method === "POST") {
      if (!aiBase || !aiKey || !aiModel) {
        return send(503, { error: "AI backend not configured on this gateway" });
      }
      const raw = await readBody(req);
      let parsed = {};
      try { parsed = JSON.parse(raw); } catch { return send(400, { error: "invalid JSON" }); }
      if (!Array.isArray(parsed.messages) || parsed.messages.length === 0) {
        return send(400, { error: "messages required" });
      }
      // Pin model + caps server-side, whatever the client asked for.
      const upstreamBody = JSON.stringify({
        model: aiModel,
        messages: parsed.messages.slice(-20),
        stream: Boolean(parsed.stream),
        max_tokens: Math.min(Number(parsed.max_tokens) || 1000, MAX_TOKENS),
        temperature: Math.min(Math.max(Number(parsed.temperature ?? 0.3), 0), 1),
      });
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 60_000);
      try {
        const r = await fetch(aiBase + "/chat/completions", {
          method: "POST",
          signal: ctl.signal,
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + aiKey },
          body: upstreamBody,
        });
        if (parsed.stream && r.body) {
          res.writeHead(r.status, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            "Access-Control-Allow-Origin": cors,
          });
          for await (const chunk of r.body) res.write(chunk);
          return res.end();
        }
        return send(r.status, await r.json().catch(() => ({})));
      } finally {
        clearTimeout(timer);
      }
    }
    if ((req.url === "/mythic/graphql" || req.url === "/mythic/auth") && req.method === "POST") {
      if (!mythicEnabled) return send(404, { error: "Mythic proxy disabled on this gateway" });
      const body = await readBody(req);
      const headers = { "Content-Type": "application/json" };
      if (req.headers.authorization && req.url === "/mythic/graphql") {
        headers.Authorization = req.headers.authorization;
      }
      const target = mythicUrl + (req.url === "/mythic/auth" ? "/auth" : "/graphql/");
      const r = await fetch(target, { method: "POST", headers, body });
      res.writeHead(r.status, {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": cors,
      });
      return res.end(await r.text());
    }
    return send(404, { error: "not found" });
  } catch (e) {
    if (e.message === "body_too_large") return send(413, { error: "request too large" });
    return send(502, { error: "upstream unavailable" });
  }
});

server.listen(port, bind, () =>
  console.log(`atma-edge-gateway: ${bind}:${port} ai=${aiBase && aiKey ? "configured" : "not-configured"} mythic_proxy=${mythicEnabled}`));
