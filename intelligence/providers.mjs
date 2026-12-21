// ATMA provider registry — one source of truth for model providers.
// Key VALUES never live here: only the env var names that hold them
// server-side. Capability scores are routing priors (0..1), to be
// replaced by measured evaluation data (see eval.mjs).
export const PROVIDERS = [
  { id: "nvidia", name: "NVIDIA NIM", baseUrl: "https://integrate.api.nvidia.com/v1",
    keyEnv: ["NVIDIA_NIM_API_KEY", "NVIDIABUILD"], openAiCompatible: true,
    models: [{ id: "nvidia/nemotron-3.5-lightning-30b-a3b", context: 128000,
      reasoning: 0.8, code: 0.8, multimodal: 0, toolUse: true, costTier: 0, latencyTier: 1 }] },
  { id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1",
    keyEnv: ["GROQ_API_KEY", "PROJECT_ATMA"], openAiCompatible: true,
    models: [{ id: "llama-3.3-70b-versatile", context: 128000,
      reasoning: 0.75, code: 0.75, multimodal: 0, toolUse: true, costTier: 1, latencyTier: 0 }] },
  { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1",
    keyEnv: ["OPENROUTER_API_KEY"], openAiCompatible: true, models: [] },
  { id: "gemini", name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    keyEnv: ["GEMINI_API_KEY", "GOOGLE_API_KEY"], openAiCompatible: true,
    models: [{ id: "gemini-3-flash-preview", context: 1000000,
      reasoning: 0.85, code: 0.85, multimodal: 0.9, toolUse: true, costTier: 1, latencyTier: 1 }] },
  { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1",
    keyEnv: ["DEEPSEEK_API_KEY"], openAiCompatible: true, models: [] },
  { id: "featherless", name: "Featherless", baseUrl: "https://api.featherless.ai/v1",
    keyEnv: ["FEATHERLESS_API_KEY"], openAiCompatible: true,
    models: [{ id: "DeepHat/DeepHat-V1-7B", context: 32768,
      reasoning: 0.6, code: 0.7, multimodal: 0, toolUse: false, costTier: 1, latencyTier: 2 }] },
  { id: "ollama-cloud", name: "Ollama Cloud", baseUrl: "https://api.ollama.com/v1",
    keyEnv: ["OLLAMA_API_KEY", "OLLAMA_CLOUD_API_KEY"], openAiCompatible: true, models: [] },
  { id: "ollama", name: "Ollama (local/edge)", baseUrl: "http://127.0.0.1:11434/v1",
    keyEnv: [], openAiCompatible: true, local: true, models: [] },
  { id: "huggingface", name: "Hugging Face", baseUrl: "https://router.huggingface.co/v1",
    keyEnv: ["HF_TOKEN", "HUGGINGFACE_API_KEY"], openAiCompatible: true, models: [] },
  { id: "openai", name: "OpenAI-compatible", baseUrl: "https://api.openai.com/v1",
    keyEnv: ["OPENAI_API_KEY"], openAiCompatible: true, models: [] },
  { id: "anthropic", name: "Anthropic-compatible", baseUrl: "https://api.anthropic.com/v1",
    keyEnv: ["ANTHROPIC_API_KEY"], openAiCompatible: false, models: [] },
  // Kindo (docs.kindo.ai): one key, OpenAI + Anthropic + MCP surfaces
  // on https://api.kindo.ai. Model IDs are upstream names; the exact
  // catalog depends on the account — discover via GET /v1/models
  // (discoverModels) and treat the entry below as a documented
  // example prior, not a guarantee of access.
  { id: "kindo", name: "Kindo", baseUrl: "https://api.kindo.ai/v1",
    keyEnv: ["KINDO_API_KEY"], openAiCompatible: true,
    models: [{ id: "claude-sonnet-4-5-20250929", context: 200000,
      reasoning: 0.9, code: 0.9, multimodal: 0.8, toolUse: true, costTier: 2, latencyTier: 1 }] },
];

export function providerById(id) {
  return PROVIDERS.find((p) => p.id === id) || null;
}

/** Which providers have a key present in this environment (names only). */
export function configuredProviders(env = process.env) {
  return PROVIDERS.map((p) => ({
    id: p.id,
    configured: p.local === true || p.keyEnv.some((name) => Boolean(env[name])),
    keyEnvUsed: p.keyEnv.find((name) => Boolean(env[name])) || null,
  }));
}

/**
 * Discover models from a provider's /models endpoint.
 * fetchImpl is injectable for tests; the key is read from env and
 * never returned or logged.
 */
export async function discoverModels(providerId, { env = process.env, fetchImpl = fetch } = {}) {
  const p = providerById(providerId);
  if (!p) throw new Error("unknown provider: " + providerId);
  const keyName = p.keyEnv.find((name) => env[name]);
  const headers = keyName ? { Authorization: "Bearer " + env[keyName] } : {};
  const r = await fetchImpl(p.baseUrl + "/models", { headers });
  if (!r.ok) return { provider: p.id, ok: false, status: r.status, models: [] };
  const data = await r.json().catch(() => ({}));
  const models = Array.isArray(data.data) ? data.data.map((m) => m.id).filter(Boolean) : [];
  return { provider: p.id, ok: true, status: r.status, models };
}
