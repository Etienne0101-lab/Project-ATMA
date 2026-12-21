"use strict";
/* ATMA Operator UI. No secret values ever reach this layer:
   native code substitutes __GATEWAY_TOKEN__ / __AI_KEY__ /
   __MYTHIC_JWT__ placeholders and strips the Mythic JWT from
   auth responses. All network goes through AtmaNative.request. */
const $ = (id) => document.getElementById(id);
const pending = new Map();
let seq = 0;
let history = [];

function settings() {
  try { return JSON.parse(AtmaNative.getSettings()); } catch { return {}; }
}
function request(method, url, headers, body, stream, onChunk) {
  return new Promise((resolve) => {
    const id = "r" + (++seq);
    pending.set(id, { resolve, onChunk });
    AtmaNative.request(id, method, url, JSON.stringify(headers || {}),
      body ? JSON.stringify(body) : "", Boolean(stream));
  });
}
window.__atmaChunk = (id, line) => {
  const p = pending.get(id);
  if (p && p.onChunk) p.onChunk(line);
};
window.__atmaDone = (id, status, body) => {
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  let parsed = body;
  try { parsed = JSON.parse(body); } catch { /* keep text */ }
  p.resolve({ status: Number(status), body: parsed });
  if (id === "mythic-login") { refreshAll(); }
};
window.__atmaSettingsChanged = () => refreshAll();

function gateway(path) {
  const s = settings();
  return (s.gatewayUrl || "").replace(/\/$/, "") + path;
}
function renderSettings() {
  const s = settings();
  $("statusStrip").textContent =
    (s.gatewayUrl ? "gateway: " + s.gatewayUrl : "gateway: not paired") +
    " · token " + (s.hasGatewayToken ? "saved" : "missing") +
    " · Mythic " + (s.hasMythicJwt ? "logged in" : "logged out");
  $("vaultBody").textContent =
    "Gateway URL: " + (s.gatewayUrl || "—") + "\n" +
    "Gateway token: " + (s.hasGatewayToken ? "saved in vault" : "not set") + "\n" +
    "Direct AI: " + (s.aiBase ? s.aiBase + " · " + (s.aiModel || "model unset") : "not configured") + "\n" +
    "Direct AI key: " + (s.hasAiKey ? "saved in vault" : "not set") + "\n" +
    "Device lock: " + (s.deviceSecure ? "on (required at launch)" : "OFF — set a PIN/biometric");
  $("mythicState").textContent = s.hasMythicJwt
    ? "Logged in (JWT in vault, never shown here)."
    : "Logged out. Pair the gateway to your Tailscale Serve name, then log in.";
}
async function refreshStatus() {
  renderSettings();
  const s = settings();
  if (!s.gatewayUrl) {
    $("statusBody").textContent = "Not paired. Vault tab → Set up vault → gateway URL + token.";
  } else {
    const r = await request("GET", gateway("/gateway/status"),
      { "x-atma-token": "__GATEWAY_TOKEN__" });
    $("statusBody").textContent = "HTTP " + r.status + "\n" +
      JSON.stringify(r.body, null, 2);
  }
  const audit = AtmaNative.getAudit();
  $("auditBody").textContent = audit
    ? audit.split("\n").map((l) => {
        const [t, a, st] = l.split("|");
        return new Date(Number(t)).toLocaleString() + "  " + a + "  " + st;
      }).join("\n")
    : "—";
}
function addMsg(role, text, demo) {
  const div = document.createElement("div");
  div.className = "msg " + role + (demo ? " demo" : "");
  div.textContent = text;
  $("chatLog").appendChild(div);
  div.scrollIntoView({ block: "end" });
  return div;
}
function persistHistory() {
  AtmaNative.saveHistory(JSON.stringify(history.slice(-50)));
}
async function sendChat() {
  const text = $("chatInput").value.trim();
  if (!text) return;
  $("chatInput").value = "";
  addMsg("user", text);
  history.push({ role: "user", content: text });
  const mode = $("chatMode").value;
  if (mode === "demo") {
    const reply = "[demo — no backend contacted] Pair the gateway in the Vault tab for live AI.";
    addMsg("assistant", reply, true);
    history.push({ role: "assistant", content: reply });
    persistHistory();
    return;
  }
  const s = settings();
  const out = addMsg("assistant", "…");
  let acc = "";
  const onChunk = (line) => {
    if (!line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (data === "[DONE]") return;
    try {
      const j = JSON.parse(data);
      const delta = j.choices?.[0]?.delta?.content || "";
      acc += delta;
      out.textContent = acc || "…";
    } catch { /* partial line */ }
  };
  const messages = [
    { role: "system", content: "You are the ATMA operator assistant. Code edits are proposals only (atma-edit:path blocks). Mythic tasks are operator-typed and confirmed; never claim to have run one." },
    ...history.slice(-10)
  ];
  let r;
  if (mode === "gateway") {
    r = await request("POST", gateway("/v1/chat/completions"),
      { "x-atma-token": "__GATEWAY_TOKEN__" },
      { messages, stream: true }, true, onChunk);
  } else {
    r = await request("POST", (s.aiBase || "").replace(/\/$/, "") + "/chat/completions",
      { "Authorization": "Bearer __AI_KEY__" },
      { model: s.aiModel, messages, stream: true }, true, onChunk);
  }
  if (!acc) {
    acc = r.status === 200
      ? (r.body?.choices?.[0]?.message?.content || JSON.stringify(r.body))
      : "HTTP " + r.status + ": " + JSON.stringify(r.body);
    out.textContent = acc;
  }
  history.push({ role: "assistant", content: acc });
  persistHistory();
}
async function mythicGraphQL(query) {
  return request("POST", gateway("/mythic/graphql"),
    { "x-atma-token": "__GATEWAY_TOKEN__", "Authorization": "Bearer __MYTHIC_JWT__" },
    { query });
}
async function refreshMythic() {
  const q = "{ payloadtype { name } c2profile { name } callback { id display_id host user } task { id display_id command } }";
  const r = await mythicGraphQL(q);
  $("mythicBody").textContent = "HTTP " + r.status + "\n" + JSON.stringify(r.body, null, 2);
}
async function createTask() {
  const callbackId = Number($("taskCallback").value);
  const command = $("taskCommand").value.trim();
  const params = $("taskParams").value.trim() || "{}";
  if (!callbackId || !command) { $("taskBody").textContent = "Callback ID and command required."; return; }
  try { JSON.parse(params); } catch { $("taskBody").textContent = "Params must be valid JSON."; return; }
  const ok = confirm("Create Mythic task?\nCallback " + callbackId + "\nCommand: " + command +
    "\nParams: " + params + "\n\nLab targets you own or are authorised to test only.");
  if (!ok) { $("taskBody").textContent = "Cancelled — nothing sent."; return; }
  const mutation = "mutation { createTask(callback_id: " + callbackId +
    ", command: " + JSON.stringify(command) +
    ", params: " + JSON.stringify(params) +
    ") { id display_id status } }";
  const r = await mythicGraphQL(mutation);
  $("taskBody").textContent = "HTTP " + r.status + "\n" + JSON.stringify(r.body, null, 2);
}
function refreshAll() { renderSettings(); refreshStatus(); }

document.querySelectorAll("nav button").forEach((b) => {
  b.addEventListener("click", () => {
    document.querySelectorAll("nav button").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll(".tab").forEach((t) =>
      t.classList.toggle("active", t.id === "tab-" + b.dataset.tab));
  });
});
$("btnStatus").addEventListener("click", refreshStatus);
$("btnSend").addEventListener("click", sendChat);
$("btnClearChat").addEventListener("click", () => {
  history = []; $("chatLog").innerHTML = ""; persistHistory();
});
$("btnMythicLogin").addEventListener("click", () => AtmaNative.openMythicLogin());
$("btnMythicList").addEventListener("click", refreshMythic);
$("btnTask").addEventListener("click", createTask);
$("btnVaultSetup").addEventListener("click", () => AtmaNative.openVaultSetup());
$("btnTermux").addEventListener("click", () => AtmaNative.openTermux());
$("btnWipe").addEventListener("click", () => {
  if (confirm("Wipe every secret, the Mythic JWT, chat history, and audit log from this phone?")) {
    AtmaNative.wipeVault();
    history = []; $("chatLog").innerHTML = "";
  }
});
$("btnAuditShare").addEventListener("click", () =>
  AtmaNative.shareText("ATMA Operator audit log\n" + $("auditBody").textContent));

try {
  history = JSON.parse(AtmaNative.loadHistory() || "[]");
  for (const m of history) addMsg(m.role === "user" ? "user" : "assistant", m.content);
} catch { history = []; }
refreshAll();
