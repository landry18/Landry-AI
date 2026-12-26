// lib/guest.js
// Toute la logique « invités » : codes d'accès, appareils enregistrés, quotas,
// compteurs pour le tableau de bord. Un seul fichier pour que les routes /api/*
// restent courtes et cohérentes entre elles.
const { redis } = require('./redis');
const { randomCode } = require('./sign');

const ONLINE_WINDOW_MS = 45 * 1000; // 3x l'intervalle de heartbeat du client (15s)
const DAY_TTL_SECONDS = 3 * 24 * 3600;

function todayKey() {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
}

/* ---------------- Réglages globaux ---------------- */
async function isEnabled() {
  const v = await redis().get('cfg:enabled');
  return v !== '0' && v !== 0; // activé par défaut tant que personne n'a explicitement coupé
}
async function setEnabled(enabled) {
  await redis().set('cfg:enabled', enabled ? '1' : '0');
}
async function getMaxDevicesGlobal() {
  const v = await redis().get('cfg:max_devices');
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : Number(process.env.GUEST_MAX_DEVICES || 10);
}
async function setMaxDevicesGlobal(n) {
  await redis().set('cfg:max_devices', String(Math.max(1, Math.floor(n))));
}

/* ---------------- Codes d'invitation ---------------- */
// Un code = { code, type: 'common'|'named', name, access:{standard,pro},
//             tokenQuota (0 = illimité), allowedModels: [] (vide = tous), enabled, createdAt }
async function getCode(code) {
  if (!code) return null;
  return redis().get('code:' + code.toUpperCase());
}
async function saveCode(entry) {
  await redis().set('code:' + entry.code, entry);
  await redis().sadd('codes:index', entry.code);
}
async function listCodes() {
  const codes = await redis().smembers('codes:index');
  if (!codes || !codes.length) return [];
  const entries = await Promise.all(codes.map((c) => redis().get('code:' + c)));
  return entries.filter(Boolean);
}
async function createCode(input) {
  const code = (input.code && String(input.code).toUpperCase()) || randomCode();
  const type = input.type === 'common' ? 'common' : 'named';
  const access = {
    standard: !!(input.access && input.access.standard),
    pro: !!(input.access && input.access.pro),
  };
  if (!access.standard && !access.pro) access.standard = true;
  const entry = {
    code,
    type,
    name: input.name ? String(input.name).slice(0, 60) : '',
    access,
    tokenQuota: Number.isFinite(Number(input.tokenQuota)) ? Math.max(0, Math.floor(Number(input.tokenQuota))) : 0,
    maxDevices: Number.isFinite(Number(input.maxDevices)) ? Math.max(1, Math.floor(Number(input.maxDevices)))
      : (type === 'common' ? 9999 : 1),
    allowedModels: Array.isArray(input.allowedModels) ? input.allowedModels.filter(Boolean) : [],
    enabled: true,
    createdAt: Date.now(),
  };
  await saveCode(entry);
  return entry;
}
async function setCodeEnabled(code, enabled) {
  const entry = await getCode(code);
  if (!entry) return null;
  entry.enabled = !!enabled;
  await saveCode(entry);
  return entry;
}
/* ✅ NOUVEAU : mise à jour partielle d'un code d'invitation (tous champs).
   Le code lui-même et sa date de création ne changent jamais.
   Même normalisation que createCode pour rester cohérent. */
async function updateCode(code, patch) {
  const entry = await getCode(code);
  if (!entry) return null;

  if (patch.type !== undefined) {
    entry.type = patch.type === 'common' ? 'common' : 'named';
  }
  if (patch.name !== undefined) {
    entry.name = String(patch.name).slice(0, 60);
  }
  if (patch.tokenQuota !== undefined) {
    const n = Number(patch.tokenQuota);
    entry.tokenQuota = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  }
  if (patch.maxDevices !== undefined) {
    const n = Number(patch.maxDevices);
    entry.maxDevices = Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1;
  }
  if (patch.access !== undefined && patch.access && typeof patch.access === 'object') {
    const access = {
      standard: !!patch.access.standard,
      pro: !!patch.access.pro,
    };
    /* Au moins un accès doit rester actif, comme à la création. */
    if (!access.standard && !access.pro) access.standard = true;
    entry.access = access;
  }
  if (patch.allowedModels !== undefined && Array.isArray(patch.allowedModels)) {
    entry.allowedModels = patch.allowedModels
      .map((s) => String(s).trim())
      .filter(Boolean);
  }
  if (patch.enabled !== undefined) {
    entry.enabled = !!patch.enabled;
  }

  await saveCode(entry);
  return entry;
}
async function deleteCode(code) {
  if (!code) return false;
  const key = String(code).toUpperCase();
  const existed = await redis().get('code:' + key);
  await redis().del('code:' + key);
  await redis().srem('codes:index', key);
  return !!existed;
}

/* ---------------- Appareils (un par connexion invitée persistante) ---------------- */
// Un appareil = { id, code, name, createdAt, lastSeen, tokensUsedTotal, messagesTotal, revoked }
async function getDevice(id) {
  if (!id) return null;
  return redis().get('device:' + id);
}
async function saveDevice(device) {
  await redis().set('device:' + device.id, device);
  await redis().sadd('devices:index', device.id);
}
async function listDevices() {
  const ids = await redis().smembers('devices:index');
  if (!ids || !ids.length) return [];
  const entries = await Promise.all(ids.map((id) => redis().get('device:' + id)));
  return entries.filter(Boolean);
}
async function countDevicesForCode(code) {
  const all = await listDevices();
  return all.filter((d) => d.code === code && !d.revoked).length;
}
async function countDevicesGlobal() {
  const all = await listDevices();
  return all.filter((d) => !d.revoked).length;
}
async function registerOrTouchDevice(id, codeEntry) {
  let device = await getDevice(id);
  const now = Date.now();
  if (!device) {
    device = { id, code: codeEntry.code, name: codeEntry.name || '', createdAt: now,
      lastSeen: now, tokensUsedTotal: 0, messagesTotal: 0, revoked: false };
  } else {
    device.lastSeen = now;
    device.code = codeEntry.code; // utile si l'invité se reconnecte avec un autre code
    device.name = codeEntry.name || device.name;
  }
  await saveDevice(device);
  return device;
}
async function touchDeviceSeen(id) {
  const device = await getDevice(id);
  if (!device) return null;
  device.lastSeen = Date.now();
  await saveDevice(device);
  return device;
}
async function revokeDevice(id) {
  const device = await getDevice(id);
  if (!device) return null;
  device.revoked = true;
  await saveDevice(device);
  return device;
}

/* ---------------- Compteurs d'usage ---------------- */
async function recordMessage(deviceId, tokens) {
  const device = await getDevice(deviceId);
  if (device) {
    device.messagesTotal = (device.messagesTotal || 0) + 1;
    device.tokensUsedTotal = (device.tokensUsedTotal || 0) + (tokens || 0);
    device.lastSeen = Date.now();
    await saveDevice(device);
  }
  const day = todayKey();
  const total = await redis().incr('stat:messages:' + day);
  if (total === 1) await redis().expire('stat:messages:' + day, DAY_TTL_SECONDS);
}
async function messagesToday() {
  return Number((await redis().get('stat:messages:' + todayKey())) || 0);
}

/* ---------------- Génération en cours (pour « Générations en cours ») ---------------- */
async function generatingIncr() { return redis().incr('stat:generating'); }
async function generatingDecr() {
  const n = await redis().decr('stat:generating');
  if (n < 0) await redis().set('stat:generating', 0);
  return Math.max(0, n);
}
async function generatingCount() {
  const n = Number((await redis().get('stat:generating')) || 0);
  return Math.max(0, n);
}

function isOnline(device) {
  return !!device && !device.revoked && (Date.now() - (device.lastSeen || 0)) < ONLINE_WINDOW_MS;
}

/* Forme attendue par renderGuestQuota() côté client. */
function buildGuestProfile(device, codeEntry) {
  if (codeEntry.type === 'named' && codeEntry.tokenQuota > 0) {
    const used = (device && device.tokensUsedTotal) || 0;
    const quota = codeEntry.tokenQuota;
    const remaining = Math.max(0, quota - used);
    return {
      kind: 'named',
      name: codeEntry.name || (device && device.name) || '',
      tokenQuota: quota,
      tokensUsed: used,
      tokensRemaining: remaining,
      tokenQuotaPercent: Math.min(100, Math.round((used / quota) * 1000) / 10),
    };
  }
  return { kind: codeEntry.type === 'named' ? 'named' : 'common', name: codeEntry.name || '' };
}

module.exports = {
  isEnabled, setEnabled, getMaxDevicesGlobal, setMaxDevicesGlobal,
  getCode, saveCode, listCodes, createCode, setCodeEnabled, updateCode, deleteCode,
  getDevice, saveDevice, countDevicesForCode, countDevicesGlobal, listDevices,
  registerOrTouchDevice, touchDeviceSeen, revokeDevice,
  recordMessage, messagesToday,
  generatingIncr, generatingDecr, generatingCount,
  isOnline, todayKey, buildGuestProfile,
};
