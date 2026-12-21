// ATMA model router — requirement-aware scoring with fallback chain.
// Priors come from providers.mjs; measured eval data should replace
// them over time. Expensive is never assumed better: cost and
// latency are penalties, capability fit is the reward.
import { PROVIDERS, configuredProviders } from "./providers.mjs";

const DEFAULTS = {
  reasoning: 0.5, code: 0.5, multimodal: 0, minContext: 0,
  needsToolUse: false, maxCostTier: 3, maxLatencyTier: 3,
  weights: { fit: 1, cost: 0.15, latency: 0.1 },
};

export function scoreModel(model, req) {
  if (model.context < req.minContext) return null;
  if (req.needsToolUse && !model.toolUse) return null;
  if (model.costTier > req.maxCostTier) return null;
  if (model.latencyTier > req.maxLatencyTier) return null;
  const fit =
    model.reasoning * req.reasoning +
    model.code * req.code +
    model.multimodal * req.multimodal;
  return fit * req.weights.fit
    - model.costTier * req.weights.cost
    - model.latencyTier * req.weights.latency;
}

/**
 * Rank configured provider/model pairs for a task.
 * Returns [{provider, model, score}] best-first; empty means no
 * configured provider can meet the requirements — the caller must
 * say so, not silently downgrade.
 */
export function route(requirements = {}, env = process.env) {
  const req = { ...DEFAULTS, ...requirements,
    weights: { ...DEFAULTS.weights, ...(requirements.weights || {}) } };
  const configured = new Set(
    configuredProviders(env).filter((c) => c.configured).map((c) => c.id));
  const ranked = [];
  for (const p of PROVIDERS) {
    if (!configured.has(p.id)) continue;
    for (const m of p.models) {
      const score = scoreModel(m, req);
      if (score !== null) ranked.push({ provider: p.id, model: m.id, score });
    }
  }
  return ranked.sort((a, b) => b.score - a.score);
}
