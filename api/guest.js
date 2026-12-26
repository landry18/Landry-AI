// api/guest.js
// Toutes les routes /api/guest/* dans UN seul fichier = UNE seule fonction
// serverless côté Vercel (le plan Hobby limite à 12 fonctions par déploiement).
// vercel.json réécrit /api/guest/<action> vers /api/guest?action=<action>,
// donc les URLs appelées par app.js (/api/guest/me, /api/guest/login, …)
// ne changent pas.
const guest = require('../lib/guest');
const guestSession = require('../lib/guestSession');
const { tierConfig } = require('../lib/tiers');
const { fetchUpstreamModels } = require('../lib/upstream');
const { getJsonBody } = require('../lib/http');

/* ✅ NOUVEAU : normalise un modèle brut de l'API (Inferway ou autre)
   pour qu'il ait toujours un format cohérent côté frontend. */
function normalizeUpstreamModel(m) {
  if (!m || typeof m !== 'object') return null;
  const raw = (m.model && typeof m.model === 'object') ? m.model : m;
  let id = raw.id ?? raw.name ?? raw.display_name ?? raw.model;
  if (id && typeof id === 'object') id = id.id ?? id.name ?? id.display_name;
  if (!id || typeof id !== 'string') return null;
  const pricing = (raw.pricing && typeof raw.pricing === 'object') ? raw.pricing : {};
  const eff = (raw.effective_pricing && typeof raw.effective_pricing === 'object') ? raw.effective_pricing : {};
  const priceIn = Number(eff.input) || Number(pricing.input) || null;
  const priceOut = Number(eff.output) || Number(pricing.output) || null;
  const ctxRaw = raw.context_length ?? raw.context_window ?? raw.max_context_tokens ?? 0;
  return {
    id,
    family: (typeof raw.owned_by === 'string' && raw.owned_by) || (id.includes('/') ? id.split('/')[0] : ''),
    priceIn,
    priceOut,
    free: priceIn === 0 && priceOut === 0,
    contextLength: ctxRaw,
    vision: raw.vision === true || raw.supports_vision === true || null,
    reasoning: raw.reasoning === true || raw.supports_reasoning === true || null,
  };
}

async function handleMe(req, res) {
  const configured = Boolean(process.env.API_KEY || process.env.STANDARD_API_KEY || process.env.PRO_API_KEY);
  const enabled = await guest.isEnabled();
  const deviceId = guestSession.currentDeviceId(req);
  const device = deviceId ? await guest.getDevice(deviceId) : null;
  if (!device || device.revoked) return res.status(200).json({ configured, authenticated: false, enabled });
  const entry = await guest.getCode(device.code);
  if (!entry || !entry.enabled) return res.status(200).json({ configured, authenticated: false, enabled });
  res.status(200).json({
    configured, authenticated: true, enabled,
    settings: { allowedModels: entry.allowedModels, allowedAccess: entry.access },
    guest: guest.buildGuestProfile(device, entry),
  });
}

async function handleLogin(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: { message: 'Méthode non autorisée.' } });
  const body = getJsonBody(req);
  const code = String(body.code || '').trim();
  if (!code) return res.status(400).json({ error: { message: 'Entre un code d'accès.' } });

  const enabled = await guest.isEnabled();
  if (!enabled) return res.status(403).json({ error: { message: 'L'accès invité est temporairement coupé.' } });

  const entry = await guest.getCode(code);
  if (!entry || !entry.enabled) return res.status(401).json({ error: { message: 'Code invalide ou désactivé.' } });

  let deviceId = guestSession.currentDeviceId(req);
  let device = deviceId ? await guest.getDevice(deviceId) : null;
  if (!device || device.revoked) {
    const [usedForCode, usedGlobal, maxGlobal] = await Promise.all([
      guest.countDevicesForCode(entry.code), guest.countDevicesGlobal(), guest.getMaxDevicesGlobal(),
    ]);
    if (usedForCode >= entry.maxDevices) {
      return res.status(403).json({ error: { message: 'Limite d'appareils atteinte pour ce code d'invitation.' } });
    }
    if (usedGlobal >= maxGlobal) {
      return res.status(403).json({ error: { message: 'Limite globale d'appareils invités atteinte. Réessaie plus tard.' } });
    }
    deviceId = guestSession.newDeviceId();
  }
  device = await guest.registerOrTouchDevice(deviceId, entry);
  guestSession.setDeviceCookie(res, deviceId);

  res.status(200).json({
    configured: true, authenticated: true, enabled: true,
    settings: { allowedModels: entry.allowedModels, allowedAccess: entry.access },
    guest: guest.buildGuestProfile(device, entry),
  });
}

async function handleLogout(req, res) {
  res.status(200).json({ ok: true });
}

async function handleHeartbeat(req, res) {
  const deviceId = guestSession.currentDeviceId(req);
  if (!deviceId) return res.status(401).json({ error: { message: 'Session invitée introuvable.' } });
  const device = await guest.touchDeviceSeen(deviceId);
  if (!device || device.revoked) return res.status(401).json({ error: { message: 'Session invitée révoquée.' } });
  const entry = await guest.getCode(device.code);
  if (!entry || !entry.enabled) return res.status(401).json({ error: { message: 'Ce code d'invitation a été désactivé.' } });
  const enabled = await guest.isEnabled();
  res.status(200).json({
    enabled,
    settings: { allowedModels: entry.allowedModels, allowedAccess: entry.access },
    guest: guest.buildGuestProfile(device, entry),
  });
}

async function handleModels(req, res) {
  const deviceId = guestSession.currentDeviceId(req);
  const device = deviceId ? await guest.getDevice(deviceId) : null;
  if (!device || device.revoked) return res.status(401).json({ error: { message: 'Session invitée requise.' } });
  const entry = await guest.getCode(device.code);
  if (!entry || !entry.enabled) return res.status(401).json({ error: { message: 'Ce code d'invitation a été désactivé.' } });

  const accesses = { standard: [], pro: [] };
  for (const tierId of ['standard', 'pro']) {
    if (!entry.access[tierId]) continue;
    const tier = tierConfig(tierId);
    if (!tier || !tier.base || !tier.key) continue;
    try {
      const rawList = await fetchUpstreamModels(tier);
      /* ✅ Normalisation : chaque modèle brut est converti en objet propre
         avec id, prix, contexte — le frontend affichera toujours des chaînes,
         plus de [object Object]. */
      const list = rawList.map(normalizeUpstreamModel).filter(Boolean);
      /* ✅ Filtrage robuste : on compare l'ID normalisé avec les IDs autorisés.
         Si le champ allowedModels est vide, on garde TOUS les modèles.
         Les modèles gratuits (prix = 0) restent toujours inclus. */
      if (entry.allowedModels && entry.allowedModels.length) {
        const allowed = entry.allowedModels.map((s) => String(s).trim().toLowerCase());
        accesses[tierId] = list.filter((m) =>
          m.free || allowed.includes(m.id.toLowerCase())
        );
      } else {
        accesses[tierId] = list;
      }
    } catch { /* fournisseur indisponible : on laisse la liste vide pour ce tier */ }
  }
  res.status(200).json({ accesses, allowedModels: entry.allowedModels, allowedAccess: entry.access });
}

/* ✅ NOUVEAU : vérifie si un modèle est gratuit en se basant sur le prix
   (au lieu du champ inexistant "free" dans l'API Inferway). */
async function isFreeModel(tier, modelId) {
  try {
    const rawList = await fetchUpstreamModels(tier);
    const list = rawList.map(normalizeUpstreamModel).filter(Boolean);
    const m = list.find((x) => x.id === modelId);
    return !!(m && m.free);
  } catch { return false; }
}

async function handleChat(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: { message: 'Méthode non autorisée.' } });

  const enabled = await guest.isEnabled();
  if (!enabled) return res.status(403).json({ error: { message: 'L'accès invité est temporairement coupé.' } });

  const deviceId = guestSession.currentDeviceId(req);
  const device = deviceId ? await guest.getDevice(deviceId) : null;
  if (!device || device.revoked) return res.status(401).json({ error: { message: 'Session invitée requise.' } });

  const entry = await guest.getCode(device.code);
  if (!entry || !entry.enabled) return res.status(401).json({ error: { message: 'Ce code d'invitation a été désactivé.' } });

  const body = getJsonBody(req);
  const tierId = body.access === 'pro' ? 'pro' : 'standard';
  if (!entry.access[tierId]) return res.status(403).json({ error: { message: 'Cet accès n'est pas autorisé pour ton code.' } });

  const tier = tierConfig(tierId);
  if (!tier || !tier.base || !tier.key) {
    return res.status(503).json({ error: { message: 'Cet accès n'est pas configuré côté serveur pour le moment.' } });
  }

  /* ✅ Vérification du modèle autorisé : comparaison insensible à la casse,
     avec repli sur les modèles gratuits (prix = 0). */
  if (entry.allowedModels && entry.allowedModels.length) {
    const modelId = String(body.model || '').trim().toLowerCase();
    const allowed = entry.allowedModels.map((s) => String(s).trim().toLowerCase());
    if (!allowed.includes(modelId) && !(await isFreeModel(tier, body.model))) {
      return res.status(403).json({ error: { message: 'Ce modèle n'est pas autorisé pour ton code d'invitation.' } });
    }
  }

  if (entry.type === 'named' && entry.tokenQuota > 0 && (device.tokensUsedTotal || 0) >= entry.tokenQuota) {
    return res.status(403).json({ error: { message: 'Ton quota de tokens est épuisé pour cet accès invité.' } });
  }

  const payload = Object.assign({}, body);
  delete payload.access;

  await guest.generatingIncr();
  let upstream;
  try {
    upstream = await fetch(tier.base.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tier.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    await guest.generatingDecr();
    return res.status(502).json({ error: { message: 'Connexion impossible vers le fournisseur.' } });
  }

  res.status(upstream.status);
  upstream.headers.forEach((value, key) => {
    const k = key.toLowerCase();
    if (['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(k)) return;
    res.setHeader(key, value);
  });

  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text().catch(() => '');
    await guest.generatingDecr();
    return res.end(text);
  }

  let usageTokens = 0;
  let buffer = '';
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      res.write(chunk);
      buffer += chunk;
      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        try {
          const json = JSON.parse(data);
          if (json.usage && json.usage.total_tokens) usageTokens = json.usage.total_tokens;
        } catch { /* ligne non-JSON ignorée */ }
      }
    }
  } catch (e) { /* connexion coupée côté client ou réseau */ }

  await guest.generatingDecr();
  await guest.recordMessage(deviceId, usageTokens);
  res.end();
}

module.exports = async (req, res) => {
  const action = req.query && req.query.action;
  switch (action) {
    case 'me': return handleMe(req, res);
    case 'login': return handleLogin(req, res);
    case 'logout': return handleLogout(req, res);
    case 'heartbeat': return handleHeartbeat(req, res);
    case 'models': return handleModels(req, res);
    case 'chat': return handleChat(req, res);
    default: return res.status(404).json({ error: { message: 'Route invitée inconnue.' } });
  }
};
