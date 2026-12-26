// lib/upstream.js
const { normalizeModel, extractModelArray } = require('./normalizeModel');

async function fetchUpstreamModels(tier) {
  const res = await fetch(tier.base.replace(/\/+$/, '') + '/models', {
    headers: { Authorization: 'Bearer ' + tier.key },
  });
  if (!res.ok) throw new Error('Réponse ' + res.status + ' du fournisseur.');
  const data = await res.json().catch(() => null);
  const raw = extractModelArray(data);
  const seen = new Set();
  return raw.map((m) => normalizeModel(m)).filter((m) => m && !seen.has(m.id) && seen.add(m.id));
}

module.exports = { fetchUpstreamModels };
