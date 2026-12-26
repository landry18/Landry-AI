// lib/normalizeModel.js
// Port côté serveur de la fonction normalizeModel() du front (app.js), pour que
// /api/guest/models renvoie des objets complets (prix, contexte, vision…) et que
// les invités voient les mêmes informations que toi.
function numOrNull(v) {
  if (typeof v === 'number' && isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && isFinite(Number(v))) return Number(v);
  return null;
}
function pickNum(obj, keys) {
  if (!obj || typeof obj !== 'object') return null;
  for (const k of keys) { const n = numOrNull(obj[k]); if (n != null) return n; }
  return null;
}
function fmtCtx(v) {
  const n = numOrNull(v);
  if (n == null) return typeof v === 'string' ? v : '';
  if (n >= 1e6) return (Math.round(n / 1e5) / 10).toString().replace('.', ',') + 'M';
  if (n >= 1e3) return Math.round(n / 1e3) + 'K';
  return String(n);
}
function normalizeModel(m) {
  if (!m || typeof m !== 'object' || !m.id) return null;
  const id = String(m.id);
  // Format confirmé pour inferway.ai : m.pricing.input / m.pricing.output ($ par million).
  const pricing = (m.pricing && typeof m.pricing === 'object') ? m.pricing : {};
  const priceIn = pickNum(pricing, ['input', 'input_per_million', 'prompt_per_million', 'in_per_million'])
    ?? pickNum(m, ['price_in_per_million', 'input_price_per_million', 'prompt_price_per_million']);
  const priceOut = pickNum(pricing, ['output', 'output_per_million', 'completion_per_million', 'out_per_million'])
    ?? pickNum(m, ['price_out_per_million', 'output_price_per_million', 'completion_price_per_million']);
  const modalities = Array.isArray(m.input_modalities) ? m.input_modalities
    : (m.architecture && Array.isArray(m.architecture.input_modalities)
      ? m.architecture.input_modalities
      : (Array.isArray(m.modalities) ? m.modalities : null));
  let vision = null;
  if (m.vision === true || m.supports_vision === true) vision = true;
  else if (modalities) vision = modalities.some((x) => /image|vision/i.test(String(x)));
  const caps = Array.isArray(m.capabilities) ? m.capabilities.map(String) : null;
  let reasoning = null;
  if (m.reasoning === true || m.supports_reasoning === true) reasoning = true;
  else if (caps) reasoning = caps.some((x) => /reason/i.test(x));
  const ctxRaw = m.context_length ?? m.context_window ?? m.max_context_tokens
    ?? m.max_context ?? m.ctx ?? m.context;
  // inferway.ai ne renvoie ni champ "free" ni quota dans /models (vérifié) : le prix réel
  // est la seule info fiable ; "free" ne reste vrai qu'au cas, rare, d'un prix à 0.
  return {
    id,
    family: (typeof m.owned_by === 'string' && m.owned_by) || (id.includes('/') ? id.split('/')[0] : ''),
    ctx: fmtCtx(ctxRaw) || '',
    vision, reasoning, priceIn, priceOut,
    free: priceIn === 0 && priceOut === 0,
  };
}
function extractModelArray(data) {
  return Array.isArray(data) ? data
    : (data && Array.isArray(data.data) ? data.data
      : (data && Array.isArray(data.models) ? data.models : []));
}
module.exports = { normalizeModel, extractModelArray };
