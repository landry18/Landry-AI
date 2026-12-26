// lib/http.js
// Vercel parse déjà automatiquement le JSON dans req.body quand le Content-Type
// est application/json. On garde quand même un filet de sécurité.
function getJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body) {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return {};
}
module.exports = { getJsonBody };
