// api/admin.js — toutes les routes /api/admin/* dans un seul fichier (même
// raison que api/guest.js : rester sous la limite de 12 fonctions du plan Hobby).
const crypto = require('crypto');
const guest = require('../lib/guest');
const adminAuth = require('../lib/adminAuth');
const { getJsonBody } = require('../lib/http');

async function handleLogin(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: { message: 'Méthode non autorisée.' } });
  const expected = process.env.ADMIN_PASSWORD || '';
  if (!expected) return res.status(503).json({ error: { message: 'Mot de passe admin non configuré (variable ADMIN_PASSWORD).' } });
  const body = getJsonBody(req);
  const password = String(body.password || '');
  const a = Buffer.from(password);
  const b = Buffer.from(expected);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!ok) return res.status(401).json({ error: { message: 'Mot de passe incorrect.' } });
  adminAuth.setAdminCookie(res);
  res.status(200).json({ ok: true });
}

async function handleLogout(req, res) {
  adminAuth.clearAdminCookie(res);
  res.status(200).json({ ok: true });
}

async function handleStats(req, res) {
  if (!adminAuth.requireAdmin(req, res)) return;
  const [enabled, generating, messagesToday, devices, devicesMax] = await Promise.all([
    guest.isEnabled(), guest.generatingCount(), guest.messagesToday(), guest.listDevices(), guest.getMaxDevicesGlobal(),
  ]);
  const active = devices.filter((d) => !d.revoked);
  const online = active.filter(guest.isOnline);
  res.status(200).json({
    enabled, generating,
    onlineCount: online.length,
    devicesUsed: active.length,
    devicesMax,
    messagesToday,
    devices: active
      .sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0))
      .map((d) => ({
        id: d.id, code: d.code, name: d.name, online: guest.isOnline(d),
        firstSeen: d.createdAt, lastSeen: d.lastSeen,
        messagesTotal: d.messagesTotal || 0, tokensUsedTotal: d.tokensUsedTotal || 0,
      })),
  });
}

async function handleInvites(req, res) {
  if (!adminAuth.requireAdmin(req, res)) return;
  if (req.method === 'GET') {
    const [codes, devices] = await Promise.all([guest.listCodes(), guest.listDevices()]);
    const withCounts = codes
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .map((c) => ({ ...c, devicesUsed: devices.filter((d) => d.code === c.code && !d.revoked).length }));
    return res.status(200).json({ codes: withCounts });
  }
  if (req.method === 'POST') {
    const body = getJsonBody(req);
    if (!body.access || (!body.access.standard && !body.access.pro)) {
      return res.status(400).json({ error: { message: 'Choisis au moins un accès (standard ou pro).' } });
    }
    const entry = await guest.createCode(body);
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const proto = req.headers['x-forwarded-proto'] || 'https';
    return res.status(200).json({ code: entry, link: proto + '://' + host + '/invite?code=' + entry.code });
  }
  if (req.method === 'PATCH') {
    const body = getJsonBody(req);
    if (!body.code) return res.status(400).json({ error: { message: 'Code manquant.' } });

    /* ✅ Construction du patch : on ne met à jour que les champs fournis */
    const patch = {};
    if (body.type !== undefined) patch.type = body.type;
    if (body.name !== undefined) patch.name = String(body.name).trim();
    if (body.tokenQuota !== undefined) patch.tokenQuota = Number(body.tokenQuota) || 0;
    if (body.maxDevices !== undefined) patch.maxDevices = Math.max(1, Number(body.maxDevices) || 1);
    if (body.access !== undefined && typeof body.access === 'object') {
      patch.access = {
        standard: !!body.access.standard,
        pro: !!body.access.pro,
      };
      if (!patch.access.standard && !patch.access.pro) {
        return res.status(400).json({ error: { message: 'Choisis au moins un accès (standard ou pro).' } });
      }
    }
    if (body.allowedModels !== undefined && Array.isArray(body.allowedModels)) {
      patch.allowedModels = body.allowedModels.map((s) => String(s).trim()).filter(Boolean);
    }
    if (body.enabled !== undefined) patch.enabled = !!body.enabled;

    const entry = await guest.updateCode(body.code, patch);
    if (!entry) return res.status(404).json({ error: { message: 'Code introuvable.' } });
    return res.status(200).json({ code: entry });
  }
  if (req.method === 'DELETE') {
    const body = getJsonBody(req);
    const deleted = await guest.deleteCode(body.code);
    if (!deleted) return res.status(404).json({ error: { message: 'Code introuvable.' } });
    return res.status(200).json({ ok: true });
  }
  res.status(405).json({ error: { message: 'Méthode non autorisée.' } });
}

async function handleRevoke(req, res) {
  if (!adminAuth.requireAdmin(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: { message: 'Méthode non autorisée.' } });
  const body = getJsonBody(req);
  const device = await guest.revokeDevice(body.deviceId);
  if (!device) return res.status(404).json({ error: { message: 'Appareil introuvable.' } });
  res.status(200).json({ ok: true });
}

async function handleToggle(req, res) {
  if (!adminAuth.requireAdmin(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: { message: 'Méthode non autorisée.' } });
  const body = getJsonBody(req);
  await guest.setEnabled(!!body.enabled);
  res.status(200).json({ ok: true });
}

module.exports = async (req, res) => {
  const action = req.query && req.query.action;
  switch (action) {
    case 'login': return handleLogin(req, res);
    case 'logout': return handleLogout(req, res);
    case 'stats': return handleStats(req, res);
    case 'invites': return handleInvites(req, res);
    case 'revoke': return handleRevoke(req, res);
    case 'toggle': return handleToggle(req, res);
    default: return res.status(404).json({ error: { message: 'Route admin inconnue.' } });
  }
};
