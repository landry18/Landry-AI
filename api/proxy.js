// api/proxy.js — regroupe /api/proxy/models et /api/proxy/chat dans un seul fichier.
const { getJsonBody } = require('../lib/http');

async function handleModels(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: { message: 'Méthode non autorisée.' } });
  const auth = req.headers.authorization || '';
  const key = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const body = getJsonBody(req);
  const base = String(body.base || '').replace(/\/+$/, '');
  if (!key || !base) return res.status(400).json({ error: { message: 'Clé ou URL de base manquante.' } });
  let upstream;
  try {
    upstream = await fetch(base + '/models', { headers: { Authorization: 'Bearer ' + key } });
  } catch {
    return res.status(502).json({ error: { message: 'Connexion impossible vers le fournisseur.' } });
  }
  const text = await upstream.text();
  res.status(upstream.status);
  res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
  res.end(text);
}

async function handleChat(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: { message: 'Méthode non autorisée.' } });
  const auth = req.headers.authorization || '';
  const key = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const body = getJsonBody(req);
  const base = String(body.base || '').replace(/\/+$/, '');
  if (!key || !base) return res.status(400).json({ error: { message: 'Clé ou URL de base manquante.' } });
  const payload = Object.assign({}, body);
  delete payload.base;

  let upstream;
  try {
    upstream = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    return res.status(502).json({ error: { message: 'Connexion impossible vers le fournisseur.' } });
  }

  res.status(upstream.status);
  upstream.headers.forEach((value, k) => {
    const kk = k.toLowerCase();
    if (['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(kk)) return;
    res.setHeader(k, value);
  });
  if (!upstream.body) { res.end(await upstream.text().catch(() => '')); return; }
  const reader = upstream.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(value);
    }
  } catch { /* connexion coupée */ }
  res.end();
}

module.exports = async (req, res) => {
  const action = req.query && req.query.action;
  if (action === 'models') return handleModels(req, res);
  if (action === 'chat') return handleChat(req, res);
  res.status(404).json({ error: { message: 'Route proxy inconnue.' } });
};
