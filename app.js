'use strict';
/* Landry AI — logique navigateur, zéro dépendance.
   Entrée = envoyer · Ctrl/Cmd + Entrée = nouvelle ligne.
   Bouton « Copier » universel · Pièces jointes multiples. */

const GUEST_MODE = window.location.pathname === '/invite' || window.location.pathname === '/invite/';
const LS_CONVS = GUEST_MODE ? 'landry_ai_guest_conversations_v1' : 'landry_ai_conversations_v1';
const LS_ACTIVE = GUEST_MODE ? 'landry_ai_guest_active_conversation' : 'landry_ai_active_conversation';
const LS_ACTIVE_ACCESS = GUEST_MODE ? 'landry_ai_guest_access' : 'landry_ai_active_access';
const LS_ACCESS_LIST = 'landry_ai_access_list_v1';

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
const $ = (s) => document.querySelector(s);
/* ✅ NOTIFICATIONS : alerte quand une réponse est terminée */
let _notifTimer = null;

async function requestNotificationPermission() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    const permission = await Notification.requestPermission();
    return permission === 'granted';
  } catch { return false; }
}

function notifyGenerationDone(title, body) {
  console.log('🔔 Notification :', title);

  /* Fallback 1 : titre de l'onglet (fonctionne TOUJOURS) */
  const original = document.title;
  document.title = '✅ ' + title;
  if (_notifTimer) clearTimeout(_notifTimer);
  _notifTimer = setTimeout(() => { document.title = original; }, 8000);

  /* Fallback 2 : toast visuel dans l'interface */
  const toastEl = document.querySelector('#toast');
  if (toastEl) {
    toastEl.textContent = '✅ ' + title;
    toastEl.style.display = 'block';
    setTimeout(() => { toastEl.style.display = 'none'; }, 4000);
  }

  /* Méthode principale : notification navigateur */
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(title, { body, icon: '/icon.svg', tag: 'landry-gen' });
    } catch (e) { console.warn('Erreur notification :', e); }
  }
}

function setupNotifications() {
  if (!('Notification' in window) || Notification.permission !== 'default') return;
  const banner = document.createElement('div');
  banner.style.cssText = 'position:fixed;bottom:20px;right:20px;background:#10131c;' +
    'border:1px solid #242938;border-radius:14px;padding:16px;z-index:200;max-width:300px;' +
    'box-shadow:0 8px 30px rgba(0,0,0,.4);font-size:13.5px;color:#eef1fb';
  banner.innerHTML =
    '<p style="margin:0 0 12px">🔔 <b>Être notifié ?</b><br>' +
    '<span style="color:#8a90a8;font-size:12.5px">Alerte quand une réponse est terminée.</span></p>' +
    '<div style="display:flex;gap:8px">' +
    '<button id="btn-notif-yes" style="flex:1;padding:8px;border-radius:8px;background:#6c8cff;border:none;color:#06070c;cursor:pointer;font-weight:600">Activer</button>' +
    '<button id="btn-notif-no" style="flex:1;padding:8px;border-radius:8px;background:#151826;border:1px solid #242938;color:#eef1fb;cursor:pointer">Plus tard</button>' +
    '</div>';
  document.body.appendChild(banner);
  document.getElementById('btn-notif-yes').addEventListener('click', async () => {
    const granted = await requestNotificationPermission();
    if (granted) {
      new Notification('Landry AI', { body: 'Notifications activées !' });
    }
    banner.remove();
  });
  document.getElementById('btn-notif-no').addEventListener('click', () => banner.remove());
}

/* ✅ NOUVEAU : notifications navigateur quand la page est en arrière-plan */
async function requestNotificationPermission() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const permission = await Notification.requestPermission();
  return permission === 'granted';
}
function notifyGenerationDone(title, body) {
  /* On ne notifie que si l'onglet n'est pas visible */
  if (document.hidden && Notification.permission === 'granted') {
    new Notification(title, {
      body: body,
      icon: '/icon.svg',
      badge: '/icon.svg',
      tag: 'landry-ai-generation', /* évite les doublons */
      requireInteraction: false,
    });
  }
}
const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const fmtInt = (n) => new Intl.NumberFormat('fr-FR').format(Math.round(n || 0));
const fmtCost = (n) => (n || 0).toFixed(4).replace('.', ',') + ' $';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- Accès API définis par l'utilisateur ---------------- */
function loadAccessList() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_ACCESS_LIST) || 'null');
    if (Array.isArray(raw)) return raw.filter((a) => a && typeof a === 'object' && a.id);
  } catch { /* stockage illisible : on repart de zéro */ }
  return null;
}
function saveAccessList() {
  try { localStorage.setItem(LS_ACCESS_LIST, JSON.stringify(accessList)); }
  catch { showError('Stockage local plein ou indisponible : impossible d’enregistrer tes accès.'); }
}
function migrateOldKeys() {
  const found = [];
  try {
    const std = localStorage.getItem('cartel_standard_api_key');
    if (std) found.push({ id: 'standard', name: 'Standard', base: 'https://api.inferway.ai/v1', key: std, proxy: false });
  } catch { /* ignore */ }
  try {
    const pro = localStorage.getItem('cartel_pro_api_key');
    if (pro) found.push({ id: 'pro', name: 'Pro', base: '', key: pro, proxy: true });
  } catch { /* ignore */ }
  return found;
}
let accessList = loadAccessList();
if (!accessList) { accessList = migrateOldKeys(); saveAccessList(); }
function accessById(id) { return accessList.find((a) => a.id === id) || null; }
function providerInfo(id) {
  return accessById(id) || { id: id || '', name: id || 'Accès', base: '', key: '', proxy: false };
}
function getKey(id) {
  if (GUEST_MODE) return '';
  const a = accessById(id);
  return a ? (a.key || '') : '';
}
function firstAccessId() { return accessList.length ? accessList[0].id : ''; }
let activeProvider = GUEST_MODE ? 'standard' : (localStorage.getItem(LS_ACTIVE_ACCESS) || firstAccessId());
if (!GUEST_MODE && activeProvider && !accessById(activeProvider)) activeProvider = firstAccessId();

function modelsRequest(info, key) {
  if (GUEST_MODE) return fetch('/api/guest/models', { credentials: 'same-origin' });
  if (info.proxy) return fetch('/api/proxy/models', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ base: info.base }),
  });
  return fetch(info.base.replace(/\/+$/, '') + '/models', { headers: { Authorization: 'Bearer ' + key } });
}
function chatRequest(info, key, payload, signal) {
  if (GUEST_MODE) return fetch('/api/guest/chat', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({}, payload, { access: info.id })), signal,
  });
  if (info.proxy) return fetch('/api/proxy/chat', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({ base: info.base }, payload)), signal,
  });
  return fetch(info.base.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload), signal,
  });
}
function providerOf(conv) { return conv && conv.provider ? conv.provider : activeProvider; }
function sideProviderOf(conv) {
  const side = conv && conv.side;
  return side && side.provider ? side.provider : providerOf(conv);
}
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
/* ✅ CORRECTION 1 : normalizeModel gère désormais les objets imbriqués
   (m.model.id, m.name, m.display_name) et lit effective_pricing (prix réel
   après réduction) avant pricing. Plus jamais de [object Object]. */
function normalizeModel(m) {
  if (!m || typeof m !== 'object') return null;
  const raw = (m.model && typeof m.model === 'object') ? m.model : m;
  let id = raw.id ?? raw.name ?? raw.display_name ?? raw.model;
  if (id && typeof id === 'object') id = id.id ?? id.name ?? id.display_name;
  if (!id || typeof id !== 'string') return null;
  const pricing = (raw.pricing && typeof raw.pricing === 'object') ? raw.pricing : {};
  const eff = (raw.effective_pricing && typeof raw.effective_pricing === 'object') ? raw.effective_pricing : {};
  const priceIn = pickNum(eff, ['input'])
    ?? pickNum(pricing, ['input', 'input_per_million', 'prompt_per_million', 'in_per_million'])
    ?? pickNum(raw, ['price_in_per_million', 'input_price_per_million', 'prompt_price_per_million']);
  const priceOut = pickNum(eff, ['output'])
    ?? pickNum(pricing, ['output', 'output_per_million', 'completion_per_million', 'out_per_million'])
    ?? pickNum(raw, ['price_out_per_million', 'output_price_per_million', 'completion_price_per_million']);
  const modalities = Array.isArray(raw.input_modalities) ? raw.input_modalities
    : (raw.architecture && Array.isArray(raw.architecture.input_modalities)
      ? raw.architecture.input_modalities
      : (Array.isArray(raw.modalities) ? raw.modalities : null));
  let vision = null;
  if (raw.vision === true || raw.supports_vision === true) vision = true;
  else if (modalities) vision = modalities.some((x) => /image|vision/i.test(String(x)));
  const caps = Array.isArray(raw.capabilities) ? raw.capabilities.map(String) : null;
  let reasoning = null;
  if (raw.reasoning === true || raw.supports_reasoning === true) reasoning = true;
  else if (caps) reasoning = caps.some((x) => /reason/i.test(x));
  const ctxRaw = raw.context_length ?? raw.context_window ?? raw.max_context_tokens
    ?? raw.max_context ?? raw.ctx ?? raw.context;
  return {
    id,
    family: (typeof raw.owned_by === 'string' && raw.owned_by) || (id.includes('/') ? id.split('/')[0] : ''),
    ctx: fmtCtx(ctxRaw) || '',
    vision, reasoning, priceIn, priceOut,
    free: priceIn === 0 && priceOut === 0,
  };
}
function extractContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content))
    return content.map((part) => (part && (part.text || part.content)) || '').join('');
  return '';
}

/* ---------------- Pièces jointes multiples ---------------- */
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 6;
const MAX_TEXT_BYTES = 400 * 1024;
const IMG_MAX_SIDE = 1024;

const TEXT_EXT_RE = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|ya?ml|ini|env|log|js|mjs|cjs|jsx|ts|tsx|html?|css|scss|sass|py|rb|php|go|rs|java|kt|c|h|cpp|hpp|cs|swift|sql|sh|bash|zsh|ps1|vue|svelte|toml)$/i;

function fmtBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return v + ' o';
  if (v < 1048576) return Math.round(v / 1024) + ' Ko';
  return (Math.round(v / 1048576 * 10) / 10).toString().replace('.', ',') + ' Mo';
}
function guessKind(file) {
  const type = (file.type || '').toLowerCase();
  const name = file.name || '';
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('text/') || TEXT_EXT_RE.test(name)) return 'text';
  if (type === 'application/pdf' || /\.pdf$/i.test(name)) return 'pdf';
  return 'binary';
}
function readFileAs(file, mode) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('Lecture impossible : ' + file.name));
    if (mode === 'text') r.readAsText(file); else r.readAsDataURL(file);
  });
}
function compressImage(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, IMG_MAX_SIDE / Math.max(img.width || 1, img.height || 1));
      if (scale >= 1 && dataUrl.length < 900 * 1024) return resolve(dataUrl);
      const c = document.createElement('canvas');
      c.width = Math.round((img.width || IMG_MAX_SIDE) * scale);
      c.height = Math.round((img.height || IMG_MAX_SIDE) * scale);
      const ctx = c.getContext('2d');
      if (!ctx) return resolve(dataUrl);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      try { resolve(c.toDataURL('image/jpeg', 0.7)); } catch { resolve(dataUrl); }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
async function buildAttachment(file) {
  const kind = guessKind(file);
  const base = { id: uid(), name: file.name || 'fichier', mime: file.type || '',
                 size: file.size || 0, kind };
  if (kind === 'image') {
    return Object.assign(base, { dataUrl: await compressImage(await readFileAs(file, 'data')) });
  }
  if (kind === 'text') {
    let text = await readFileAs(file, 'text');
    if (text.length > MAX_TEXT_BYTES) text = text.slice(0, MAX_TEXT_BYTES) + '\n… (texte tronqué)';
    return Object.assign(base, { text });
  }
  return Object.assign(base, { dataUrl: await readFileAs(file, 'data') });
}
/* Rétrocompatibilité avec les anciennes conversations (m.image) */
function attachmentsOf(m) {
  if (m && Array.isArray(m.attachments) && m.attachments.length) return m.attachments;
  if (m && m.image) return [{ id: 'legacy', kind: 'image', name: 'image',
    mime: 'image/*', size: 0, dataUrl: m.image }];
  return [];
}
function messageParts(m, atts, fallback) {
  const parts = [];
  const text = String((m && m.content) || '').trim() || fallback;
  if (text) parts.push({ type: 'text', text });
  for (const a of atts) {
    if (a.kind === 'image') {
      parts.push({ type: 'image_url', image_url: { url: a.dataUrl } });
    } else if (a.kind === 'text') {
      parts.push({ type: 'text', text: '### Fichier : ' + a.name + '\n' + (a.text || '') });
    } else {
      parts.push({ type: 'file', file: { filename: a.name, file_data: a.dataUrl } });
    }
  }
  return parts.length === 1 && parts[0].type === 'text' ? parts[0].text : parts;
}
function attachmentChip(att, onRemove) {
  const el = document.createElement('span');
  el.className = 'att-chip';
  el.innerHTML = att.kind === 'image'
    ? '<img src="' + att.dataUrl + '" alt="">'
    : '<span class="att-ico" aria-hidden="true">' + ICO_FILE + '</span>';
  const label = document.createElement('span');
  label.className = 'att-name';
  label.textContent = att.name + (att.size ? ' · ' + fmtBytes(att.size) : '');
  label.title = label.textContent;
  el.appendChild(label);
  if (onRemove) {
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'att-x';
    rm.setAttribute('aria-label', 'Retirer ' + att.name);
    rm.textContent = '✕';
    rm.addEventListener('click', () => onRemove(att.id));
    el.appendChild(rm);
  }
  return el;
}
async function addFiles(files, target) {
  const store = target === 'side' ? sideAttachedFiles : attachedFiles;
  const err = target === 'side' ? showSideError : showError;
  const list = [...files].slice(0, MAX_FILES - store.length);
  if (!list.length) { err('Maximum ' + MAX_FILES + ' fichiers par message.'); return; }
  const heavy = list.filter((f) => f.size > MAX_FILE_BYTES).map((f) => f.name);
  const ok = list.filter((f) => f.size <= MAX_FILE_BYTES);
  if (heavy.length) err('Trop lourd (8 Mo max) : ' + heavy.join(', '));
  if (!ok.length) return;
  try {
    store.push(...await Promise.all(ok.map(buildAttachment)));
    renderAttachmentPreview(target);
  } catch (e) {
    err(e.message || 'Lecture d’un fichier impossible.');
  }
}
function renderAttachmentPreview(target) {
  const store = target === 'side' ? sideAttachedFiles : attachedFiles;
  const box = $(target === 'side' ? '#side-attach-preview' : '#attach-preview');
  if (!box) return;
  box.innerHTML = '';
  if (!store.length) { box.hidden = true; return; }
  for (const att of store) {
    box.appendChild(attachmentChip(att, (id) => {
      const i = store.findIndex((x) => x.id === id);
      if (i >= 0) { store.splice(i, 1); renderAttachmentPreview(target); }
    }));
  }
  box.hidden = false;
}

/* ---------------- Copie universelle ---------------- */
async function copyTextExact(text) {
  const exact = String(text == null ? '' : text);
  if (!exact) return;
  if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(exact); return; } catch { /* repli */ }
  }
  const prevActive = document.activeElement;
  const area = document.createElement('textarea');
  area.value = exact;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.style.cssText =
    'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;' +
    'outline:0;background:transparent;color:transparent;font-size:16px;' +
    'opacity:0;z-index:-1;white-space:pre;';
  document.body.appendChild(area);
  area.focus();
  area.select();
  area.setSelectionRange(0, exact.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  area.remove();
  if (prevActive && typeof prevActive.focus === 'function') prevActive.focus();
  if (!ok) throw new Error('Copie impossible dans ce navigateur.');
}

/* ---------------- État global ---------------- */
let modelsByProvider = {};
let liveByProvider = {};
let errorByProvider = {};
let modalProvider = activeProvider;
function modelsFor(provider) { return modelsByProvider[provider] || []; }
function defaultModelFor(provider) {
  const list = modelsFor(provider);
  return list.length ? list[0].id : '';
}
let conversations = loadConversations();
let activeId = localStorage.getItem(LS_ACTIVE) || (conversations[0] && conversations[0].id) || null;
let attachedFiles = [];
let sideAttachedFiles = [];
let abortCtrl = null;
let streaming = false;
let sessionTokens = 0, sessionCost = 0;
let modelFilter = 'all';
let modelTarget = 'main';
let sideStreaming = false;
let sideAbortCtrl = null;
let guestSettings = null;
let guestHeartbeatTimer = null;
let guestModelsLive = false;
let guestEnabledKnown = true;
let guestProfile = null;
let editingAccessId = null;

/* ---------------- Icônes ---------------- */
const ROBOT_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 6v7" stroke="#e5484d" stroke-width="4" stroke-linecap="round"/><circle cx="32" cy="6" r="4" fill="#e5484d"/><rect x="10" y="15" width="44" height="36" rx="14" fill="#e5484d"/><rect x="4" y="27" width="7" height="14" rx="3.5" fill="#c93a3f"/><rect x="53" y="27" width="7" height="14" rx="3.5" fill="#c93a3f"/><circle cx="23" cy="31" r="4.2" fill="#2b0d0e"/><circle cx="41" cy="31" r="4.2" fill="#2b0d0e"/><path d="M24 42q8 6 16 0" stroke="#2b0d0e" stroke-width="3.4" fill="none" stroke-linecap="round"/></svg>';
const CHAT_ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M21 12a8 8 0 0 1-8 8H4l2.3-2.9A8 8 0 1 1 21 12Z"/></svg>';
function ico(w, paths) {
  return '<svg width="' + w + '" height="' + w + '" viewBox="0 0 24 24" fill="none" ' +
    'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ' +
    'aria-hidden="true">' + paths + '</svg>';
}
const ICO_COPY = ico(19, '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>');
const ICO_COPY_SM = ico(15, '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>');
const ICO_LIKE = ico(19, '<path d="M7 11v9H4v-9ZM7 11l4.2-7.2c1.6 0 2.6 1.1 2.4 2.7L13 10h6.2c1.2 0 2 1.1 1.7 2.3l-1.2 5.4c-.2 1.1-1.2 1.9-2.3 1.9H7"/>');
const ICO_DISLIKE = ico(19, '<path d="M17 13V4h3v9ZM17 13l-4.2 7.2c-1.6 0-2.6-1.1-2.4-2.7L11 14H4.8c-1.2 0-2-1.1-1.7-2.3l1.2-5.4C4.5 5.2 5.5 4.4 6.6 4.4H17"/>');
const ICO_REGEN = ico(19, '<path d="M20 12a8 8 0 1 1-2.3-5.6M20 3v4.5h-4.5"/>');
const ICO_SHARE = ico(19, '<path d="M12 15V4M8 7.5 12 3.5l4 4M5 13v6a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-6"/>');
const ICO_EDIT = ico(19, '<path d="M16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1 1-4Z"/>');
const ICO_SPARK = ico(18, '<path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4Z"/><path d="M19 15.5l.8 2.2 2.2.8-2.2.8L19 21.5l-.8-2.2-2.2-.8 2.2-.8Z"/>');
const ICO_CHEV = ico(16, '<path d="m6 9 6 6 6-6"/>');
const ICO_SWAP = ico(16, '<path d="M4 8h13M14 4.5 17.5 8 14 11.5M20 16H7M10 12.5 6.5 16l3.5 3.5"/>');
const ICO_FILE = ico(16, '<path d="M7 3h7l4 4v13a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 20V4.5A1.5 1.5 0 0 1 7 3Z"/><path d="M14 3v4h4"/>');
const ICO_TOKENS = ico(15, '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.2"/>');
const ICO_COST = ico(15, '<rect x="4" y="6" width="16" height="13" rx="2.5"/><path d="M4 10.5h16M8 15.5h4"/>');

function shortModel(id) { return String(id || '').split('/').pop(); }
function relTime(ts) {
  const d = Date.now() - (ts || 0);
  if (d < 60e3) return 'à l’instant';
  if (d < 3600e3) return 'il y a ' + Math.floor(d / 60e3) + ' min';
  if (d < 86400e3) return 'il y a ' + Math.floor(d / 3600e3) + ' h';
  const date = new Date(ts);
  const yest = new Date(); yest.setDate(yest.getDate() - 1);
  if (date.toDateString() === yest.toDateString()) return 'hier';
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}
function ensureSide(conv) {
  if (!conv.side || typeof conv.side !== 'object')
    conv.side = { provider: providerOf(conv), model: conv.model || defaultModelFor(providerOf(conv)),
      effort: 'ultra', messages: [] };
  if (!Array.isArray(conv.side.messages)) conv.side.messages = [];
  if (!conv.side.provider) conv.side.provider = providerOf(conv);
  if (!conv.side.model) conv.side.model = defaultModelFor(conv.side.provider);
  if (!conv.side.effort) conv.side.effort = 'ultra';
  return conv.side;
}

/* ---------------- Conversations ---------------- */
function loadConversations() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_CONVS) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw;
  } catch { return []; }
}
function saveConversations() {
  try { localStorage.setItem(LS_CONVS, JSON.stringify(conversations)); }
  catch { showError('Stockage local plein : supprime d’anciennes conversations ou des pièces jointes.'); }
  if (activeId) localStorage.setItem(LS_ACTIVE, activeId);
}
function activeConv() { return conversations.find((c) => c.id === activeId) || null; }
function modelMeta(id, provider) {
  return modelsFor(provider || activeProvider).find((m) => m.id === id)
    || { id: id || '', family: id && id.includes('/') ? id.split('/')[0] : '',
      ctx: '', vision: null, reasoning: null, priceIn: null, priceOut: null, free: false };
}
function isFree(id, provider) { return modelMeta(id, provider).free === true; }
function newConversation() {
  const conv = {
    id: uid(), title: 'Nouvelle conversation', provider: activeProvider,
    model: defaultModelFor(activeProvider),
    system: '', temperature: 0.7, maxTokens: '', reasoningEffort: 'high',
    messages: [], side: { provider: activeProvider, model: defaultModelFor(activeProvider),
      effort: 'ultra', messages: [] },
    createdAt: Date.now(), updatedAt: Date.now(),
  };
  conversations.unshift(conv);
  activeId = conv.id;
  saveConversations(); renderAll();
  $('#input').focus();
  return conv;
}
function ensureConv() { return activeConv() || newConversation(); }

/* ---------------- Markdown ---------------- */
function highlight(code) {
  const re = /(\/\/[^\n]*|#[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`]*`)|\b(const|let|var|function|return|if|else|for|while|class|import|from|export|new|await|async|def|print|True|False|None|true|false|null|void|int|public|private|static)\b|\b(\d+(?:\.\d+)?)\b/g;
  let out = '', last = 0, m;
  while ((m = re.exec(code)) !== null) {
    out += esc(code.slice(last, m.index));
    const cls = m[1] ? 'tok-c' : m[2] ? 'tok-s' : m[3] ? 'tok-k' : 'tok-n';
    out += '<span class="' + cls + '">' + esc(m[0]) + '</span>';
    last = m.index + m[0].length;
  }
  return out + esc(code.slice(last));
}
function inlineMd(s) {
  let h = esc(s);
  h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
  h = h.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  h = h.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  h = h.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return h;
}
function renderMarkdown(text) {
  const lines = String(text || '').split('\n');
  let html = '', i = 0, list = null;
  const closeList = () => { if (list) { html += list === 'ul' ? '</ul>' : '</ol>'; list = null; } };
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      closeList();
      const lang = line.slice(3).trim();
      const buf = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      const ext = { js:'js', javascript:'js', ts:'ts', typescript:'ts', py:'py', python:'py',
        html:'html', css:'css', json:'json', bash:'sh', sh:'sh', php:'php', java:'java',
        c:'c', cpp:'cpp', go:'go', rs:'rs', sql:'sql', yaml:'yml', yml:'yml' }[lang.toLowerCase()];
      const fname = ext ? 'code.' + ext : (lang || 'code');
      const source = buf.join('\n');
      const gutter = buf.map((_, n) => String(n + 1)).join('\n');
      const highlighted = buf.map((l) => highlight(l)).join('\n');
      html += '<div class="code-block"><div class="code-head"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>' +
        '<span class="file-ico" aria-hidden="true">' + ICO_FILE + '</span>' +
        '<span class="fname">' + esc(fname) + '</span>' +
        '<button class="copy-code" type="button" data-copy-source="' +
        encodeURIComponent(source) + '">' + ICO_COPY_SM + 'Copier</button></div>' +
        '<div class="code-body"><pre class="code-gutter" aria-hidden="true">' + gutter + '</pre>' +
        '<pre class="code-pre"><code data-lang="' + esc(lang) + '">' + highlighted +
        '</code></pre></div></div>';
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      closeList();
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      html += '<table><thead><tr>' + cells(line).map((c) => '<th>' + inlineMd(c) + '</th>').join('') + '</tr></thead><tbody>';
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        html += '<tr>' + cells(lines[i]).map((c) => '<td>' + inlineMd(c) + '</td>').join('') + '</tr>'; i++;
      }
      html += '</tbody></table>'; continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) { closeList(); const n = h[1].length; html += '<h' + n + '>' + inlineMd(h[2]) + '</h' + n + '>'; i++; continue; }
    if (/^\s*[-*]\s+/.test(line)) {
      if (list !== 'ul') { closeList(); html += '<ul>'; list = 'ul'; }
      html += '<li>' + inlineMd(line.replace(/^\s*[-*]\s+/, '')) + '</li>'; i++; continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      if (list !== 'ol') { closeList(); html += '<ol>'; list = 'ol'; }
      html += '<li>' + inlineMd(line.replace(/^\s*\d+[.)]\s+/, '')) + '</li>'; i++; continue;
    }
    if (/^\s*>\s?/.test(line)) { closeList(); html += '<blockquote>' + inlineMd(line.replace(/^\s*>\s?/, '')) + '</blockquote>'; i++; continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { closeList(); html += '<hr>'; i++; continue; }
    if (!line.trim()) { closeList(); i++; continue; }
    closeList(); html += '<p>' + inlineMd(line) + '</p>'; i++;
  }
  closeList();
  return html;
}

/* ---------------- Rendu interface ---------------- */
function renderConvList() {
  const q = ($('#conv-search').value || '').toLowerCase();
  const list = $('#conv-list');
  const items = conversations.filter((c) => !q || c.title.toLowerCase().includes(q) ||
    c.messages.some((m) => (m.content || '').toLowerCase().includes(q)));
  list.innerHTML = items.length ? '' : '<p class="muted" style="padding:6px 8px">Aucune conversation.</p>';
  const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
  const startWeek = startToday.getTime() - 6 * 86400e3;
  const groups = [
    ["Aujourd’hui", items.filter((c) => (c.updatedAt || 0) >= startToday.getTime())],
    ['Cette semaine', items.filter((c) => (c.updatedAt || 0) >= startWeek && (c.updatedAt || 0) < startToday.getTime())],
    ['Plus anciennes', items.filter((c) => (c.updatedAt || 0) < startWeek)],
  ];
  for (const [label, group] of groups) {
    if (!group.length) continue;
    const h = document.createElement('div');
    h.className = 'conv-group'; h.textContent = label;
    list.appendChild(h);
    for (const c of group) {
      const row = document.createElement('div');
      row.className = 'conv-item' + (c.id === activeId ? ' active' : '');
      row.setAttribute('role', 'button'); row.tabIndex = 0;
      const accessLabel = GUEST_MODE ? '' : (providerInfo(providerOf(c)).name || 'Accès') + ' · ';
      row.innerHTML = '<span class="conv-ico">' + CHAT_ICO + '</span>' +
        '<span class="conv-txt"><span class="t" title="' + esc(c.title) + '">' + esc(c.title) + '</span>' +
        '<span class="sub">' + esc(accessLabel + (shortModel(c.model) || 'modèle à choisir')) + ' · ' + relTime(c.updatedAt) + '</span></span>' +
        '<button class="dots" aria-label="Options de la conversation" aria-haspopup="menu">···</button>';
      const open = () => { activeId = c.id; saveConversations(); renderAll(); closeSidebarMobile(); };
      row.addEventListener('click', (e) => { if (!e.target.closest('.dots,.conv-menu')) open(); });
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === row) open(); });
      row.querySelector('.dots').addEventListener('click', (e) => {
        e.stopPropagation();
        document.querySelectorAll('.conv-menu').forEach((m) => m.remove());
        const menu = document.createElement('div');
        menu.className = 'conv-menu'; menu.setAttribute('role', 'menu');
        menu.innerHTML = '<button data-m="rename">Renommer</button>' +
          '<button data-m="export">Exporter en Markdown</button>' +
          '<button data-m="delete" class="danger">Supprimer</button>';
        row.appendChild(menu);
        menu.addEventListener('click', (ev) => {
          const act = ev.target.dataset && ev.target.dataset.m;
          menu.remove();
          if (act === 'rename') {
            const t = prompt('Nouveau titre de la conversation :', c.title);
            if (t && t.trim()) { c.title = t.trim().slice(0, 90); saveConversations(); renderConvList(); }
          } else if (act === 'export') {
            exportConversation(c);
          } else if (act === 'delete') {
            if (!confirm('Supprimer définitivement « ' + c.title + ' » ?')) return;
            conversations = conversations.filter((x) => x.id !== c.id);
            if (activeId === c.id) activeId = conversations[0] ? conversations[0].id : null;
            saveConversations(); renderAll();
          }
        });
        setTimeout(() => document.addEventListener('click', function h2(ev) {
          if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('click', h2); }
        }), 0);
      });
      list.appendChild(row);
    }
  }
}

function renderWelcome() {
  const conv = activeConv();
  const prov = conv ? providerOf(conv) : activeProvider;
  const hasAnyAccess = GUEST_MODE || accessList.length > 0;
  const hasKey = GUEST_MODE || !!getKey(prov);
  const empty = !conv || conv.messages.filter((m) => m.role !== 'notice').length === 0;
  if (GUEST_MODE) {
    $('#welcome').innerHTML = empty ? `
    <div class="hero">
      <div class="logo-big" aria-hidden="true"><svg viewBox="0 0 100 100"><path fill-rule="evenodd" fill="#e5484d" d="M50 6 L88 28 L88 72 L50 94 L12 72 L12 28 Z M34 30 L34 68 L66 68 L66 56 L46 56 L46 30 Z"/></svg></div>
      <h1>Landry AI</h1>
      <p>Bienvenue dans ton espace invité. Tes conversations restent sur cet appareil,
      dans une session séparée. Choisis un modèle autorisé dans la barre de saisie,
      puis pose ta première question.</p>
      <div class="cards">
        <div class="card"><b>1 · Aucune inscription</b><span>Ton code personnel connecte cet appareil une seule fois. Ta session reste ensuite mémorisée pendant la durée autorisée.</span></div>
        <div class="card"><b>2 · Quota visible</b><span>Ton quota en tokens, ton utilisation et ton restant sont affichés dans la barre latérale et mis à jour après chaque réponse.</span></div>
        <div class="card"><b>3 · Discute</b><span>Streaming, code copiable, pièces jointes multiples et chat latéral pour explorer le contexte.</span></div>
      </div>
    </div>` : '';
    return;
  }
  $('#welcome').innerHTML = empty ? `
    <div class="hero">
      <div class="logo-big" aria-hidden="true"><svg viewBox="0 0 100 100"><path fill-rule="evenodd" fill="#e5484d" d="M50 6 L88 28 L88 72 L50 94 L12 72 L12 28 Z M34 30 L34 68 L66 68 L66 56 L46 56 L46 30 Z"/></svg></div>
      <h1>Landry AI</h1>
      <p>Un chat, les accès que tu veux : ajoute une ou plusieurs API (ton propre fournisseur,
      ton propre serveur), donne-leur un nom, choisis l’accès et le modèle dans la barre de
      saisie, compare les réponses, garde ton historique, et pose tes questions de contexte dans
      le chat latéral, avec son propre accès et modèle.</p>
      <div class="cards">
        <div class="card"><b>1 · Ajoute un accès</b><span>${hasAnyAccess
          ? (hasKey ? 'Accès « ' + esc(providerInfo(prov).name) + ' » prêt. Tu peux discuter dès maintenant, et ajouter d’autres accès quand tu veux.'
                     : 'Tu as un accès enregistré, mais il lui manque une clé.')
          : 'Donne un nom, une URL de base et une clé à ton premier accès API.'}</span>
          ${hasAnyAccess ? '' : '<br><button id="hero-key">Ajouter mon premier accès →</button>'}</div>
        <div class="card"><b>2 · Accès et modèle</b><span>Les modèles affichés sont ceux que ton API retourne en direct avec ta clé : aucun catalogue inventé.</span></div>
        <div class="card"><b>3 · Discute</b><span>Streaming, raisonnement repliable, code copiable, pièces jointes (images, texte, PDF), export Markdown.</span></div>
      </div>
    </div>` : '';
  const hk = $('#hero-key');
  if (hk) hk.addEventListener('click', () => { openModal('#settings-modal'); renderAccessList(); });
}

function reasoningHtml(reasoning, open) {
  if (!reasoning) return '';
  const steps = Math.max(1, reasoning.split(/\n\s*\n/).filter((x) => x.trim()).length);
  return '<details class="reasoning"' + (open ? ' open' : '') + '><summary>' +
    '<span class="spark" aria-hidden="true">' + ICO_SPARK + '</span> Raisonnement ' +
    '<span class="chev-r" aria-hidden="true">' + ICO_CHEV + '</span>' +
    '<span class="steps">' + steps + (steps > 1 ? ' étapes' : ' étape') + '</span></summary>' +
    '<div>' + esc(reasoning) + '</div></details>';
}
function metaBadges(m) {
  const out = [];
  if (m.model) out.push('<span class="meta-badge"><span class="robot-mini">' + ROBOT_SVG + '</span>' + esc((!GUEST_MODE && m.provider ? providerInfo(m.provider).name + ' · ' : '') + m.model) + '</span>');
  if (m.usage) out.push('<span class="meta-badge"><span class="meta-ico">' + ICO_TOKENS + '</span>' + fmtInt(m.usage.total) + ' tokens</span>');
  if (typeof m.cost === 'number') {
    const free = isFree(m.model, m.provider);
    out.push('<span class="meta-badge"><span class="meta-ico">' + ICO_COST + '</span>' + (free && m.cost === 0 ? '0,00 $ · gratuit' : '≈ ' + fmtCost(m.cost)) + '</span>');
  }
  return out.join('');
}
function contentWithReasoning(m, open) {
  const content = m.content || '';
  if (!m.reasoning) return '<div class="md">' + renderMarkdown(content) + '</div>';
  const splitAt = content.indexOf('\n\n');
  if (splitAt < 0)
    return '<div class="md">' + renderMarkdown(content) + '</div>' + reasoningHtml(m.reasoning, open);
  return '<div class="md">' + renderMarkdown(content.slice(0, splitAt)) + '</div>' +
    reasoningHtml(m.reasoning, open) +
    '<div class="md">' + renderMarkdown(content.slice(splitAt + 2)) + '</div>';
}
function msgHtml(m, idx) {
  if (m.role === 'notice') {
    return '<div class="notice" role="status"><span class="swap" aria-hidden="true">' + ICO_SWAP + '</span><span>' + esc(m.content) + '</span></div>';
  }
  if (m.role === 'user') {
    const atts = attachmentsOf(m);
    const imgs = atts.filter((a) => a.kind === 'image')
      .map((a) => '<img class="attached" src="' + a.dataUrl + '" alt="' + esc(a.name || 'Image jointe') + '">').join('');
    const chips = atts.filter((a) => a.kind !== 'image')
      .map((a) => '<span class="att-chip"><span class="att-ico" aria-hidden="true">' + ICO_FILE + '</span>' +
        '<span class="att-name" title="' + esc(a.name) + '">' + esc(a.name) +
        (a.size ? ' · ' + esc(fmtBytes(a.size)) : '') + '</span></span>').join('');
    return '<article class="msg user">' +
      '<div class="body"><div class="bubble">' + imgs + chips + '<div>' +
      esc(m.content || '').replace(/\n/g, '<br>') + '</div></div>' +
      '<div class="msg-actions">' +
      '<button data-mact="copy" data-idx="' + idx + '" title="Copier" aria-label="Copier">' + ICO_COPY + '</button>' +
      '<button data-mact="edit" data-idx="' + idx + '" title="Modifier et renvoyer" aria-label="Modifier et renvoyer">' + ICO_EDIT + '</button>' +
      '</div></div></article>';
  }
  return '<article class="msg assistant"><span class="robot" aria-hidden="true">' + ROBOT_SVG + '</span>' +
    '<div class="body">' + contentWithReasoning(m) +
    '<div class="msg-meta">' + metaBadges(m) + '</div>' +
    '<div class="msg-actions">' +
    '<button data-mact="copy" data-idx="' + idx + '" title="Copier" aria-label="Copier">' + ICO_COPY + '</button>' +
    '<button data-mact="like" data-idx="' + idx + '" title="Bonne réponse" aria-label="Bonne réponse"' +
      (m.feedback === 'like' ? ' class="active"' : '') + '>' + ICO_LIKE + '</button>' +
    '<button data-mact="dislike" data-idx="' + idx + '" title="Mauvaise réponse" aria-label="Mauvaise réponse"' +
      (m.feedback === 'dislike' ? ' class="active"' : '') + '>' + ICO_DISLIKE + '</button>' +
    '<button data-mact="regen" data-idx="' + idx + '" title="Régénérer" aria-label="Régénérer">' + ICO_REGEN + '</button>' +
    '<button data-mact="share" data-idx="' + idx + '" title="Partager (copie le texte)" aria-label="Partager">' + ICO_SHARE + '</button>' +
    '</div></div></article>';
}

function renderMessages() {
  const conv = activeConv();
  $('#messages').innerHTML = conv ? conv.messages.map(msgHtml).join('') : '';
  bindMessageActions();
  scrollBottom();
}
function bindMessageActions() {
  document.querySelectorAll('[data-mact]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const conv = activeConv(); if (!conv || streaming) return;
      const idx = Number(btn.dataset.idx); const m = conv.messages[idx]; if (!m) return;
      if (btn.dataset.mact === 'copy' || btn.dataset.mact === 'share') {
        const done = () => { btn.classList.add('active'); setTimeout(() => btn.classList.remove('active'), 1400); };
        if (btn.dataset.mact === 'share' && navigator.share) {
          navigator.share({ title: 'Landry AI', text: m.content || '' }).catch(() => {});
        } else {
          copyTextExact(m.content || '').then(done).catch(() => showError('Copie impossible dans ce navigateur.'));
        }
      } else if (btn.dataset.mact === 'like' || btn.dataset.mact === 'dislike') {
        m.feedback = m.feedback === btn.dataset.mact ? null : btn.dataset.mact;
        saveConversations(); renderMessages();
      } else if (btn.dataset.mact === 'regen') {
        conv.messages = conv.messages.slice(0, idx); saveConversations(); renderMessages(); generate();
      } else if (btn.dataset.mact === 'edit') {
        const t = prompt('Modifier ton message puis renvoyer :', m.content || '');
        if (t == null || !t.trim()) return;
        conv.messages = conv.messages.slice(0, idx);
        conv.messages.push({ role: 'user', content: t.trim(), attachments: attachmentsOf(m) });
        saveConversations(); renderMessages(); generate();
      }
    });
  });
}
function scrollBottom() {
  const sc = $('#chat-scroll');
  requestAnimationFrame(() => { sc.scrollTop = sc.scrollHeight; });
}
function renderProviderSelects() {
  const list = GUEST_MODE ? [{ id: 'standard', name: 'Standard' }, { id: 'pro', name: 'Pro' }] : accessList;
  const conv = activeConv();
  const mainId = conv ? providerOf(conv) : activeProvider;
  const sideId = conv ? sideProviderOf(conv) : activeProvider;
  const fill = (sel, current) => {
    if (!sel) return;
    sel.innerHTML = list.length
      ? list.map((a) => '<option value="' + esc(a.id) + '"' + (a.id === current ? ' selected' : '') + '>' + esc(a.name || a.id) + '</option>').join('')
      : '<option value="">Aucun accès —</option>';
  };
  fill($('#provider-select'), mainId);
  fill($('#side-provider-select'), sideId);
  const sub = $('#profile-sub');
  if (sub) sub.textContent = accessList.length ? (providerInfo(mainId).name || 'Accès') : 'Aucun accès configuré';
}
function renderModelButton() {
  const conv = activeConv();
  const prov = conv ? providerOf(conv) : activeProvider;
  const id = conv ? conv.model : defaultModelFor(prov);
  renderProviderSelects();
  $('#model-btn-name').textContent = id
    ? (window.innerWidth <= 640 ? shortModel(id) : id) : 'Choisir un modèle';
  $('#model-btn').title = GUEST_MODE
    ? (id ? 'Choisir un modèle autorisé — actuel : ' + id : 'Choisir un modèle autorisé')
    : (id
      ? 'Choisir le modèle (' + providerInfo(prov).name + ') — actuel : ' + id
      : (accessList.length ? 'Choisir un modèle — ajoute ta clé pour charger la liste' : 'Ajoute d’abord un accès API'));
  const badge = $('#model-btn-badge');
  const meta = modelMeta(id, prov);
  const dot = document.querySelector('#model-btn .dot-sep');
  /* ✅ CORRECTION 3 : le badge de prix s'affiche aussi en mode invité */
  if (id && isFree(id, prov)) {
    badge.textContent = 'gratuit'; badge.className = 'model-badge free';
    badge.style.display = ''; if (dot) dot.style.display = '';
  } else if (id && meta.priceIn != null) {
    badge.textContent = meta.priceIn + ' $/M'; badge.className = 'model-badge paid';
    badge.style.display = ''; if (dot) dot.style.display = '';
  } else {
    badge.textContent = ''; badge.className = 'model-badge';
    badge.style.display = 'none'; if (dot) dot.style.display = 'none';
  }
  const eff = $('#effort-select');
  if (eff && conv) eff.value = conv.reasoningEffort || 'high';
  if (conv) {
    const side = ensureSide(conv);
    $('#side-model-name').textContent = side.model ? shortModel(side.model) : 'Choisir un modèle';
    $('#side-model-btn').title = GUEST_MODE
      ? (side.model ? 'Modèle autorisé du chat latéral — actuel : ' + side.model
        : 'Modèle du chat latéral — à choisir')
      : (side.model
        ? 'Modèle du chat latéral (' + providerInfo(side.provider).name + ') — actuel : ' + side.model
        : 'Modèle du chat latéral — à choisir');
    $('#side-effort').value = side.effort || 'ultra';
  }
}
function renderSession() {
  const prof = $('#profile');
  if (prof) prof.title = 'Session : ' + fmtInt(sessionTokens) + ' tokens · ' + fmtCost(sessionCost);
}
function renderAll() { renderConvList(); renderWelcome(); renderMessages(); renderModelButton(); renderSession(); renderSide(); }
function showError(text, retryFn) {
  const b = $('#error-banner');
  b.innerHTML = '<span style="flex:1">' + esc(text) + '</span>' +
    (retryFn ? '<button class="btn-ghost small" id="err-retry">Réessayer</button>' : '') +
    '<button class="btn-ghost small" id="err-close">Fermer</button>';
  b.hidden = false;
  $('#err-close').addEventListener('click', () => { b.hidden = true; });
  if (retryFn) $('#err-retry').addEventListener('click', () => { b.hidden = true; retryFn(); });
  scrollBottom();
}
function hideError() { $('#error-banner').hidden = true; }

/* ---------------- Session invité ---------------- */
function applyGuestUi() {
  if (!GUEST_MODE) return;
  document.body.classList.add('guest-mode');
  const card = $('#guest-card');
  if (card) card.hidden = false;
  const settings = $('#settings-modal');
  if (settings) settings.hidden = true;
}
function renderGuestQuota(profile) {
  if (!GUEST_MODE) return;
  if (profile) guestProfile = profile;
  const guest = guestProfile;
  const card = $('#guest-card');
  const quota = $('#guest-quota');
  if (card) card.hidden = false;
  if (!guest) { if (quota) quota.hidden = true; return; }
  const name = guest.kind === 'named' && guest.name ? guest.name : 'Accès invité';
  const nameEl = $('#guest-name');
  const avatar = $('#guest-avatar');
  const subtitle = $('#guest-subtitle');
  if (nameEl) nameEl.textContent = name;
  if (avatar) avatar.textContent = name.trim().charAt(0).toUpperCase() || 'I';
  if (subtitle) subtitle.textContent = guest.kind === 'named'
    ? 'Invitation personnelle · session privée'
    : 'Code commun · session privée sur cet appareil';
  if (!quota) return;
  quota.hidden = false;
  const percentEl = $('#guest-quota-percent');
  const fill = $('#guest-quota-fill');
  const text = $('#guest-quota-text');
  if (guest.kind === 'named' && Number.isFinite(guest.tokenQuota)) {
    const percent = Math.min(100, Math.max(0, Number(guest.tokenQuotaPercent) || 0));
    if (percentEl) percentEl.textContent = String(percent).replace('.', ',') + ' %';
    if (fill) fill.style.width = percent + '%';
    if (text) text.textContent = fmtInt(guest.tokensUsed) + ' / ' + fmtInt(guest.tokenQuota) +
      ' tokens utilisés · ' + fmtInt(guest.tokensRemaining) + ' restants';
  } else {
    if (percentEl) percentEl.textContent = 'Code commun';
    if (fill) fill.style.width = '0%';
    if (text) text.textContent = 'Aucun quota personnel en tokens. Limites quotidiennes de messages appliquées.';
  }
}
function showGuestLogin(message) {
  if (!GUEST_MODE) return;
  const overlay = $('#guest-login');
  if (overlay) overlay.hidden = false;
  const error = $('#guest-login-error');
  if (error) error.textContent = message || '';
  const input = $('#guest-code');
  if (input) setTimeout(() => input.focus(), 50);
}
function hideGuestLogin() {
  const overlay = $('#guest-login');
  if (overlay) overlay.hidden = true;
  const error = $('#guest-login-error');
  if (error) error.textContent = '';
}
async function guestJson(path, options) {
  const res = await fetch(path, Object.assign({
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
  }, options || {}));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data && data.error && data.error.message
      ? data.error.message : 'Erreur du serveur (' + res.status + ').');
    err.status = res.status;
    throw err;
  }
  return data;
}
function ensureGuestModelSelection() {
  if (!GUEST_MODE) return;
  const available = [];
  for (const access of ['standard', 'pro']) {
    for (const model of modelsFor(access)) available.push({ access, id: model.id });
  }
  if (!available.length) return;
  for (const conv of conversations) {
    if (!available.some((item) => item.access === providerOf(conv) && item.id === conv.model)) {
      conv.provider = available[0].access;
      conv.model = available[0].id;
    }
    const side = ensureSide(conv);
    if (!available.some((item) => item.access === side.provider && item.id === side.model)) {
      side.provider = available[0].access;
      side.model = available[0].id;
    }
  }
  const conv = activeConv();
  if (conv) {
    activeProvider = providerOf(conv);
    localStorage.setItem(LS_ACTIVE_ACCESS, activeProvider);
  }
  saveConversations();
}
async function fetchGuestModels() {
  let data;
  try {
    data = await guestJson('/api/guest/models');
  } catch (error) {
    guestModelsLive = false;
    if (guestSettings && Array.isArray(guestSettings.allowedModels)) {
      const access = guestSettings.allowedAccess && guestSettings.allowedAccess.pro &&
        !guestSettings.allowedAccess.standard ? 'pro' : 'standard';
      modelsByProvider.standard = access === 'standard'
        ? guestSettings.allowedModels.map((id) => normalizeModel({ id })).filter(Boolean) : [];
      modelsByProvider.pro = access === 'pro'
        ? guestSettings.allowedModels.map((id) => normalizeModel({ id })).filter(Boolean) : [];
      ensureGuestModelSelection();
    }
    throw error;
  }
  const accesses = data.accesses || {};
  for (const access of ['standard', 'pro']) {
    const items = Array.isArray(accesses[access]) ? accesses[access] : [];
    modelsByProvider[access] = items
      .map((it) => (typeof it === 'string' ? normalizeModel({ id: it }) : normalizeModel(it)))
      .filter(Boolean);
    liveByProvider[access] = true;
    errorByProvider[access] = '';
  }
  if (data.allowedModels || data.allowedAccess) {
    guestSettings = Object.assign({}, guestSettings || {}, {
      allowedModels: data.allowedModels || (guestSettings && guestSettings.allowedModels) || [],
      allowedAccess: data.allowedAccess || (guestSettings && guestSettings.allowedAccess) || {},
    });
  }
  guestModelsLive = true;
  ensureGuestModelSelection();
  return true;
}
async function guestHeartbeat() {
  if (!GUEST_MODE) return;
  try {
    const data = await guestJson('/api/guest/heartbeat', { method: 'POST', body: '{}' });
    if (data.settings) guestSettings = data.settings;
    if (data.guest) renderGuestQuota(data.guest);
    if (data.enabled === false && guestEnabledKnown) {
      guestEnabledKnown = false;
      showError('L’accès invité est temporairement coupé par l’administrateur.');
    } else if (data.enabled !== false) {
      guestEnabledKnown = true;
    }
  } catch (error) {
    if (error.status === 401) {
      stopGuestHeartbeat();
      showGuestLogin('Ta session invité a expiré ou a été révoquée. Entre à nouveau le code d’accès.');
    }
  }
}
function startGuestHeartbeat() {
  if (!GUEST_MODE || guestHeartbeatTimer) return;
  guestHeartbeat();
  guestHeartbeatTimer = setInterval(guestHeartbeat, 15000);
}
function stopGuestHeartbeat() {
  if (guestHeartbeatTimer) clearInterval(guestHeartbeatTimer);
  guestHeartbeatTimer = null;
}
async function afterGuestLogin(data) {
  if (data && data.settings) guestSettings = data.settings;
  if (data && data.guest) renderGuestQuota(data.guest);
  guestEnabledKnown = !data || data.enabled !== false;
  hideGuestLogin();
  startGuestHeartbeat();
  try {
    await fetchGuestModels();
  } catch (error) {
    showError(error.message || 'Impossible de charger les modèles autorisés.');
  }
  renderAll();
}
async function checkGuestSession() {
  if (!GUEST_MODE) return;
  applyGuestUi();
  try {
    const data = await guestJson('/api/guest/me');
    if (data.settings) guestSettings = data.settings;
    if (!data.configured) {
      showGuestLogin('L’accès invité n’est pas encore configuré. Réessaie plus tard.');
      return;
    }
    if (!data.authenticated) {
      showGuestLogin(data.enabled === false ? 'L’accès invité est temporairement coupé.' : '');
      return;
    }
    await afterGuestLogin(data);
  } catch {
    showGuestLogin('Impossible de vérifier ta session invité. Vérifie ta connexion puis recharge la page.');
  }
}

/* ---------------- Modèles ---------------- */
async function fetchModels(provider) {
  if (GUEST_MODE) return fetchGuestModels();
  const prov = provider || activeProvider;
  const info = providerInfo(prov);
  const key = getKey(prov);
  if (!info.base && !info.proxy) {
    errorByProvider[prov] = 'Cet accès n’a pas d’URL de base. Modifie-le dans « Mes accès API ».';
    throw new Error(errorByProvider[prov]);
  }
  if (!key) {
    liveByProvider[prov] = false; errorByProvider[prov] = '';
    return false;
  }
  let res;
  try {
    res = await modelsRequest(info, key);
  } catch (e) {
    liveByProvider[prov] = false;
    errorByProvider[prov] = 'Connexion impossible pour ' + info.name + ' (réseau).';
    throw new Error(errorByProvider[prov]);
  }
  if (!res.ok) {
    liveByProvider[prov] = false;
    errorByProvider[prov] = errorMessage(res.status, await res.text().catch(() => ''), prov);
    throw new Error(errorByProvider[prov]);
  }
  const data = await res.json().catch(() => null);
  const raw = Array.isArray(data) ? data
    : (data && Array.isArray(data.data) ? data.data
      : (data && Array.isArray(data.models) ? data.models : []));
  const seen = new Set();
  const list = raw.map((m) => normalizeModel(m))
    .filter((m) => m && !seen.has(m.id) && seen.add(m.id));
  if (!list.length) {
    liveByProvider[prov] = false;
    errorByProvider[prov] = 'Aucun modèle retourné pour cette clé ' + info.name + '.';
    throw new Error(errorByProvider[prov]);
  }
  modelsByProvider[prov] = list;
  liveByProvider[prov] = true;
  errorByProvider[prov] = '';
  const conv = activeConv();
  if (conv && providerOf(conv) === prov && !conv.model) conv.model = list[0].id;
  if (conv) {
    const side = ensureSide(conv);
    if (side.provider === prov && !side.model) side.model = list[0].id;
  }
  return true;
}
function renderProviderTabs() {
  const tabs = $('#provider-tabs');
  if (!tabs) return;
  if (GUEST_MODE) { tabs.innerHTML = ''; return; }
  if (!accessList.length) {
    tabs.innerHTML = '<p class="muted">Aucun accès configuré. Ajoute-en un dans « Mes accès API ».</p>';
    return;
  }
  tabs.innerHTML = accessList.map((a) =>
    '<button class="chip' + (a.id === modalProvider ? ' active' : '') + '" data-provider-tab="' +
    esc(a.id) + '" role="tab">' + esc(a.name || a.id) + '</button>').join('');
  tabs.querySelectorAll('[data-provider-tab]').forEach((tab) => {
    tab.addEventListener('click', async () => {
      modalProvider = tab.dataset.providerTab;
      $('#family-filter').value = '';
      renderProviderTabs(); renderModelList();
      if (getKey(modalProvider) && !liveByProvider[modalProvider]) {
        try { await fetchModels(modalProvider); renderModelButton(); } catch { /* erreur dans la modale */ }
        renderModelList();
      }
    });
  });
}
function renderModelList() {
  const prov = GUEST_MODE ? null : modalProvider;
  const info = prov ? providerInfo(prov) : null;
  const list0 = GUEST_MODE
    ? ['standard', 'pro'].flatMap((access) =>
        modelsFor(access).map((model) => Object.assign({}, model, { guestAccess: access })))
    : modelsFor(prov);
  const q = ($('#model-search').value || '').toLowerCase();
  const fam = $('#family-filter').value;
  const conv = activeConv();
  const currentAccess = modelTarget === 'side' && conv ? sideProviderOf(conv)
    : (conv ? providerOf(conv) : prov);
  const current = GUEST_MODE
    ? (modelTarget === 'side' && conv ? ensureSide(conv).model : (conv ? conv.model : ''))
    : (modelTarget === 'side' && conv
      ? (sideProviderOf(conv) === prov ? ensureSide(conv).model : '')
      : (conv && providerOf(conv) === prov ? conv.model : ''));
  $('#model-source').textContent = GUEST_MODE
    ? (list0.length
      ? list0.length + ' modèle' + (list0.length > 1 ? 's' : '') + ' autorisé' +
        (list0.length > 1 ? 's' : '') + ' pour ton accès invité.'
      : 'Aucun modèle autorisé n’est disponible pour le moment.')
    : (!accessList.length ? 'Ajoute d’abord un accès dans « Mes accès API ».'
      : (liveByProvider[prov]
    ? list0.length + ' modèles chargés en direct avec ta clé ' + info.name + '.'
    : (errorByProvider[prov]
      ? errorByProvider[prov]
      : (getKey(prov)
          ? 'Modèles pas encore chargés. Clique « Actualiser » pour les charger avec ta clé.'
          : 'Ajoute ta clé pour cet accès puis « Actualiser » : la liste vient de ton compte, aucun catalogue n’est inventé.'))));
  const families = [...new Set(list0.map((m) => m.family).filter(Boolean))].sort();
  const sel = $('#family-filter');
  const keep = sel.value;
  sel.innerHTML = '<option value="">Toutes les familles</option>' +
    families.map((f) => '<option' + (f === keep ? ' selected' : '') + '>' + esc(f) + '</option>').join('');
  const avail = { free: list0.some((m) => m.free),
    vision: list0.some((m) => m.vision === true),
    reasoning: list0.some((m) => m.reasoning === true) };
  document.querySelectorAll('[data-filter]').forEach((chip) => {
    const f = chip.dataset.filter;
    chip.style.display = (f === 'all' || avail[f]) ? '' : 'none';
  });
  if (modelFilter !== 'all' && !avail[modelFilter]) {
    modelFilter = 'all';
    document.querySelectorAll('[data-filter]').forEach((c) =>
      c.classList.toggle('active', c.dataset.filter === 'all'));
  }
  const items = list0.filter((m) => {
    if (q && !m.id.toLowerCase().includes(q)) return false;
    if (fam && m.family !== fam) return false;
    if (modelFilter === 'free' && !m.free) return false;
    if (modelFilter === 'vision' && m.vision !== true) return false;
    if (modelFilter === 'reasoning' && m.reasoning !== true) return false;
    return true;
  });
  $('#model-list').innerHTML = items.length ? ''
    : '<p class="muted">' + (list0.length
      ? 'Aucun modèle ne correspond aux filtres.'
      : (GUEST_MODE
        ? 'Aucun modèle autorisé n’est disponible pour le moment.'
        : (accessList.length ? 'Aucun modèle chargé. Ajoute ta clé, puis clique « Actualiser ».'
          : 'Ajoute d’abord un accès dans « Mes accès API ».'))) + '</p>';
  for (const m of items) {
    const btn = document.createElement('button');
    btn.className = 'model-item' + (m.id === current && (!GUEST_MODE || m.guestAccess === currentAccess) ? ' selected' : '');
    const tags = [m.family, m.ctx ? 'contexte ' + m.ctx : '',
      m.vision === true ? 'vision' : '', m.reasoning === true ? 'raisonnement' : '']
      .filter(Boolean).join(' · ');
    /* ✅ CORRECTION 2 : les prix s'affichent aussi en mode invité,
       et « solde requis » n'apparaît que si aucun prix n'est fourni. */
    const price = m.free
      ? '<span class="badge free">gratuit</span>'
      : (m.priceIn != null && m.priceOut != null
        ? '<span>' + m.priceIn + ' $ / ' + m.priceOut + ' $</span><br><span>par 1 M tokens</span>'
        : (m.priceIn != null
          ? '<span>' + m.priceIn + ' $ / 1 M entrée</span>'
          : '<span class="badge">solde requis</span>'));
    btn.innerHTML = '<span class="info"><span class="id">' + esc(m.id) + '</span>' +
      '<span class="sub" style="display:block">' + esc(tags) + '</span></span>' +
      '<span class="price">' + price + '</span>';
    btn.addEventListener('click', () => {
      const c = ensureConv();
      const itemProv = GUEST_MODE ? m.guestAccess : prov;
      if (modelTarget === 'side') {
        const side = ensureSide(c);
        side.provider = itemProv; side.model = m.id;
      } else {
        const oldProv = providerOf(c);
        if ((oldProv !== itemProv || (c.model && c.model !== m.id)) &&
            c.messages.some((x) => x.role !== 'notice')) {
          c.messages.push({ role: 'notice', content: GUEST_MODE
            ? 'Changement de modèle  ' + (c.model || '—') + '  →  ' + m.id
            : 'Changement de modèle  ' +
              providerInfo(oldProv).name + ' · ' + (c.model || '—') + '  →  ' +
              providerInfo(itemProv).name + ' · ' + m.id });
        }
        c.provider = itemProv; c.model = m.id;
        activeProvider = itemProv; localStorage.setItem(LS_ACTIVE_ACCESS, itemProv);
      }
      c.updatedAt = Date.now();
      saveConversations(); renderModelButton(); renderMessages(); renderModelList(); renderConvList();
      closeModal('#model-modal');
    });
    $('#model-list').appendChild(btn);
  }
}

/* ---------------- Mes accès API ---------------- */
function clearAccessForm() {
  editingAccessId = null;
  
  /* Vérifie chaque élément avant de l'utiliser pour éviter l'erreur null */
  const editId = document.querySelector('#access-edit-id');
  if (editId) editId.value = '';
  
  const nameInput = document.querySelector('#access-name-input');
  if (nameInput) nameInput.value = '';
  
  const baseInput = document.querySelector('#access-base-input');
  if (baseInput) baseInput.value = '';
  
  const keyInput = document.querySelector('#access-key-input');
  if (keyInput) keyInput.value = '';
  
  const proxyInput = document.querySelector('#access-proxy-input');
  if (proxyInput) proxyInput.checked = false;
  
  const status = document.querySelector('#access-status');
  if (status) status.textContent = '';
  
  const title = document.querySelector('#access-form-title');
  if (title) title.textContent = 'Ajouter un accès';
  
  const saveBtn = document.querySelector('#btn-save-access');
  if (saveBtn) saveBtn.textContent = 'Enregistrer cet accès';
  
  const cancelBtn = document.querySelector('#btn-cancel-access');
  if (cancelBtn) cancelBtn.hidden = true;
}
function renderAccessList() {
  const box = $('#access-list');
  if (!box) return;
  if (!accessList.length) {
    box.innerHTML = '<p class="muted">Aucun accès pour l’instant. Ajoute le premier ci-dessous.</p>';
    return;
  }
  box.innerHTML = '';
  for (const a of accessList) {
    const row = document.createElement('div');
    row.className = 'access-row';
    row.innerHTML = '<span class="info"><span class="name">' + esc(a.name || a.id) + '</span>' +
      '<span class="sub">' + esc(a.base || '(URL non définie)') +
      (a.proxy ? ' · via mon proxy serveur' : '') +
      (a.key ? ' · clé enregistrée' : ' · aucune clé') + '</span></span>' +
      '<span class="acts">' +
      '<button class="btn-ghost small" data-aact="edit">Modifier</button>' +
      '<button class="btn-danger-ghost small" data-aact="delete" style="padding:7px 12px;border-radius:10px;font-size:13px">Supprimer</button>' +
      '</span>';
    row.querySelector('[data-aact="edit"]').addEventListener('click', () => {
      editingAccessId = a.id;
      $('#access-edit-id').value = a.id;
      $('#access-name-input').value = a.name || '';
      $('#access-base-input').value = a.base || '';
      $('#access-key-input').value = '';
      $('#access-key-input').placeholder = a.key ? '•••••••••••• (clé déjà enregistrée)' : 'Colle ta clé ici';
      $('#access-proxy-input').checked = !!a.proxy;
      $('#access-status').textContent = '';
      $('#access-form-title').textContent = 'Modifier « ' + (a.name || a.id) + ' »';
      $('#btn-save-access').textContent = 'Enregistrer les modifications';
      $('#btn-cancel-access').hidden = false;
      $('#access-name-input').focus();
    });
    row.querySelector('[data-aact="delete"]').addEventListener('click', () => {
      if (!confirm('Supprimer l’accès « ' + (a.name || a.id) + ' » ? Les conversations qui l’utilisent devront en choisir un autre.')) return;
      accessList = accessList.filter((x) => x.id !== a.id);
      delete modelsByProvider[a.id]; delete liveByProvider[a.id]; delete errorByProvider[a.id];
      saveAccessList();
      if (activeProvider === a.id) { activeProvider = firstAccessId(); localStorage.setItem(LS_ACTIVE_ACCESS, activeProvider); }
      if (editingAccessId === a.id) clearAccessForm();
      renderAccessList(); renderAll();
    });
    box.appendChild(row);
  }
}
async function testAccessFields(base, key, proxy) {
  if (!proxy && !base.trim()) throw new Error('Indique l’URL de base de l’API (ex. https://exemple.com/v1).');
  if (!key.trim()) throw new Error('Colle une clé à tester.');
  const info = { id: '__test__', name: 'Test', base: base.trim(), proxy: !!proxy };
  let res;
  try { res = await modelsRequest(info, key.trim()); }
  catch { throw new Error('Connexion impossible (réseau). Vérifie l’URL et ta connexion.'); }
  if (!res.ok) throw new Error(errorMessage(res.status, await res.text().catch(() => ''), null, info.name));
  const data = await res.json().catch(() => null);
  const raw = Array.isArray(data) ? data
    : (data && Array.isArray(data.data) ? data.data
      : (data && Array.isArray(data.models) ? data.models : []));
  return raw.map((m) => normalizeModel(m)).filter(Boolean).length;
}

/* ---------------- Génération ---------------- */
function errorMessage(status, bodyText, provider, nameOverride) {
  const name = nameOverride || providerInfo(provider || activeProvider).name || 'cet accès';
  let detail = '';
  try {
    const j = JSON.parse(bodyText);
    detail = (j.error && (j.error.message || j.error)) || j.message || '';
    if (typeof detail !== 'string') detail = '';
  } catch { detail = ''; }
  if (GUEST_MODE) {
    if (detail) return String(detail).slice(0, 320);
    if (status === 401) return 'Ta session invité a expiré ou a été révoquée. Entre à nouveau le code d’accès.';
    if (status === 403) return 'Cette demande n’est pas autorisée pour ton accès invité.';
    if (status === 429) return 'Limite atteinte pour ton accès invité. Réessaie plus tard.';
    if (status >= 500) return 'Service de discussion indisponible pour le moment. Réessaie dans un moment.';
    return 'La demande a été refusée (' + status + '). Vérifie le modèle choisi puis réessaie.';
  }
  const suffix = detail ? ' Détail : ' + String(detail).slice(0, 220) : '';
  if (status === 400) return 'Requête invalide pour ' + name + ' (400) : modèle ou paramètres refusés. Vérifie le modèle choisi puis réessaie.' + suffix;
  if (status === 401) return 'Clé API invalide ou inconnue pour ' + name + ' (401). Ouvre « Mes accès API », vérifie ta clé puis réessaie.' + suffix;
  if (status === 402) return 'Solde ou crédit insuffisant (402) pour ' + name + '. Vérifie ton compte ou change de modèle.' + suffix;
  if (status === 403) return 'Modèle non activé pour cette clé ' + name + ' (403). Choisis un modèle dans la liste de ton compte, puis réessaie.' + suffix;
  if (status === 404) return 'Modèle ou service introuvable pour ' + name + ' (404). Vérifie l’URL de base, recharge la liste des modèles puis réessaie.' + suffix;
  if (status === 413) return 'Requête trop volumineuse pour ' + name + ' (413). Raccourcis la conversation ou les pièces jointes puis réessaie.' + suffix;
  if (status === 429) return 'Limite atteinte pour ' + name + ' (429). Attends un peu puis réessaie, ou change de modèle.' + suffix;
  if (status === 502 || status === 503) return 'Service ' + name + ' indisponible (' + status + '). Réessaie dans un moment ou change de modèle.' + suffix;
  if (status === 504) return 'Délai dépassé côté service ' + name + ' (504). Réessaie, ou choisis un modèle plus rapide.' + suffix;
  if (status >= 500) return 'Service ' + name + ' indisponible ou modèle indisponible (' + status + '). Réessaie dans un moment ou change de modèle.' + suffix;
  return 'Erreur du service ' + name + ' (' + status + ').' + suffix;
}

function buildPayload(conv) {
  const messages = [];
  if (conv.system && conv.system.trim()) messages.push({ role: 'system', content: conv.system.trim() });
  for (const m of conv.messages) {
    if (m.role === 'user') {
      const atts = attachmentsOf(m);
      messages.push({ role: 'user',
        content: atts.length ? messageParts(m, atts, 'Décris ces pièces jointes.') : (m.content || '') });
    } else if (m.content && m.role === 'assistant') {
      messages.push({ role: m.role, content: m.content });
    }
  }
  const payload = { model: conv.model, messages, stream: true };
  if (typeof conv.temperature === 'number') payload.temperature = conv.temperature;
  if (conv.maxTokens) payload.max_tokens = Number(conv.maxTokens);
  if (conv.reasoningEffort) payload.reasoning_effort = conv.reasoningEffort;
  return payload;
}

/* Lit une réponse (JSON ou SSE) et l’ajoute (append) au message assistant fourni.
   Partagé entre une génération initiale et une reprise après coupure réseau :
   dans les deux cas on AJOUTE au contenu déjà présent, on ne l’écrase jamais. */
async function streamIntoAssistant(info, key, prov, payload, signal, assistant, paint) {
  let attempt = 0;
  for (;;) {
    attempt++;
    let res;
    try {
      res = await chatRequest(info, key, payload, signal);
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      if (attempt < 3) { await sleep(700 * attempt); continue; }
      throw new Error('Connexion impossible pour ' + info.name + ' (réseau). Vérifie ta connexion puis réessaie.');
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      if (!GUEST_MODE && [429, 502, 503, 504].includes(res.status) && attempt < 3 && !assistant.content) {
        await sleep(900 * attempt); continue;
      }
      throw new Error(errorMessage(res.status, txt, prov));
    }
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.body || ctype.includes('application/json')) {
      const data = await res.json();
      const msg = data.choices && data.choices[0] && data.choices[0].message;
      assistant.content += extractContent(msg && msg.content);
      if (msg && (msg.reasoning_content || msg.reasoning)) assistant.reasoning += (msg.reasoning_content || msg.reasoning);
      if (data.usage) assistant.usage = normUsage(data.usage);
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n');
      buffer = parts.pop();
      for (const line of parts) {
        const t = line.trim();
        if (!t.startsWith('data:')) continue;
        const data = t.slice(5).trim();
        if (data === '[DONE]') continue;
        let json; try { json = JSON.parse(data); } catch { continue; }
        if (json.usage) assistant.usage = normUsage(json.usage);
        const delta = json.choices && json.choices[0] && json.choices[0].delta;
        if (!delta) continue;
        if (delta.reasoning_content || delta.reasoning) assistant.reasoning += (delta.reasoning_content || delta.reasoning);
        if (delta.content) assistant.content += delta.content;
        paint();
      }
    }
    return;
  }
}
function makeMainPaint(assistant) {
  const bubbleEl = () => {
    const els = document.querySelectorAll('#messages .msg.assistant .body');
    return els[els.length - 1];
  };
  return () => {
    const el = bubbleEl(); if (!el) return;
    el.innerHTML = (assistant.content
        ? contentWithReasoning(assistant, true)
        : reasoningHtml(assistant.reasoning, true) +
          '<span class="typing" aria-label="Le modèle réfléchit"><i></i><i></i><i></i></span>') +
      '<div class="msg-meta">' + metaBadges(assistant) +
      '<span class="meta-badge">' + (assistant.incomplete ? 'reprise de la génération…' : 'génération…') + '</span></div>';
    scrollBottom();
  };
}
function buildContinuationPayload(conv, assistant) {
  const idx = conv.messages.indexOf(assistant);
  const payload = buildPayload({ ...conv, messages: conv.messages.slice(0, idx === -1 ? conv.messages.length : idx) });
  if (assistant.content) {
    payload.messages.push({ role: 'assistant', content: assistant.content });
    payload.messages.push({ role: 'user', content: 'Continue très exactement à partir d’où tu t’es arrêté ci-dessus, ' +
      'sans rien répéter de ce qui précède et sans le signaler, comme si tu n’avais jamais été interrompu.' });
  } else if (assistant.reasoning) {
    payload.messages.push({ role: 'user', content: 'Ta réflexion sur ma question précédente a été interrompue ' +
      'avant toute réponse. Voici exactement où tu en étais :\n\n' + assistant.reasoning +
      '\n\nReprends et termine cette réflexion à partir de ce point précis (ne la recommence pas depuis le ' +
      'début), puis donne ta réponse finale.' });
  }
  return payload;
}
async function runGenerate(conv, assistant, info, key, prov, payload) {
  const paint = makeMainPaint(assistant);
  try {
    await streamIntoAssistant(info, key, prov, payload, abortCtrl.signal, assistant, paint);
  } catch (e) {
    if (e.name === 'AbortError') {
      assistant.content = assistant.content || '_(génération arrêtée)_';
      assistant.incomplete = false;
    } else if (assistant.content || assistant.reasoning) {
      assistant.incomplete = true;
      saveConversations(); renderMessages();
      showError((e.message || 'Erreur inconnue pendant la génération.') +
        ' Ce qui a déjà été généré est conservé : « Réessayer » va continuer exactement où ça s’est arrêté, pas tout refaire.',
        () => resumeGenerate(conv, assistant, info, key, prov));
      finishStreaming();
      return;
    } else {
      conv.messages = conv.messages.filter((m) => m !== assistant);
      saveConversations(); renderMessages();
      showError(e.message || 'Erreur inconnue pendant la génération.', () => generate());
      finishStreaming();
      return;
    }
  }
  assistant.incomplete = false;
  const meta = modelMeta(assistant.model, assistant.provider);
  if (assistant.usage && meta.priceIn != null && meta.priceOut != null) {
    assistant.cost = (assistant.cost || 0) + (assistant.usage.prompt * meta.priceIn + assistant.usage.completion * meta.priceOut) / 1e6;
    sessionTokens += assistant.usage.total; sessionCost += (assistant.usage.prompt * meta.priceIn + assistant.usage.completion * meta.priceOut) / 1e6;
  } else if (assistant.usage) {
    sessionTokens += assistant.usage.total;
  }
  conv.updatedAt = Date.now();
  saveConversations(); renderMessages(); renderSession(); renderWelcome();
  if (GUEST_MODE) guestHeartbeat();
  finishStreaming();
}
async function resumeGenerate(conv, assistant, info, key, prov) {
  if (streaming) return;
  hideError();
  streaming = true;
  abortCtrl = new AbortController();
  $('#btn-send').hidden = true; $('#btn-stop').hidden = false;
  renderMessages();
  makeMainPaint(assistant)();
  await runGenerate(conv, assistant, info, key, prov, buildContinuationPayload(conv, assistant));
}
async function generate() {
  const conv = activeConv();
  if (!conv || streaming) return;
  const prov = providerOf(conv);
  const info = providerInfo(prov);
  const key = getKey(prov);
  if (!GUEST_MODE && !accessList.length) {
    showError('Ajoute d’abord un accès API : carte « Mes accès API » en bas à gauche.');
    openModal('#settings-modal'); renderAccessList();
    return;
  }
  if (!GUEST_MODE && !key) {
    showError('Ajoute d’abord ta clé API pour « ' + info.name + ' » : carte « Mes accès API » en bas à gauche.');
    openModal('#settings-modal'); renderAccessList();
    return;
  }
  if (!conv.model) {
    showError(GUEST_MODE
      ? 'Choisis d’abord un modèle autorisé dans le sélecteur.'
      : 'Choisis d’abord un modèle pour « ' + info.name + ' » : la liste se charge depuis ton compte avec ta clé.');
    modalProvider = prov; modelTarget = 'main';
    openModal('#model-modal'); renderProviderTabs(); renderModelList();
    return;
  }
  hideError();
  streaming = true;
  abortCtrl = new AbortController();
  $('#btn-send').hidden = true; $('#btn-stop').hidden = false;

  const assistant = { role: 'assistant', content: '', reasoning: '', provider: prov, model: conv.model };
  conv.messages.push(assistant);
  renderMessages();
  makeMainPaint(assistant)();

  const payload = buildPayload({ ...conv, messages: conv.messages.slice(0, -1) });
  await runGenerate(conv, assistant, info, key, prov, payload);
}
function normUsage(u) {
  return {
    prompt: u.prompt_tokens || 0,
    completion: u.completion_tokens || 0,
    total: u.total_tokens || ((u.prompt_tokens || 0) + (u.completion_tokens || 0)),
  };
}
function finishStreaming() {
  streaming = false; abortCtrl = null;
  $('#btn-send').hidden = false; $('#btn-stop').hidden = true;
  notifyGenerationDone('Réponse terminée', 'La génération dans le chat principal est prête.');
}

function sendMessage() {
  if (streaming) return;
  const input = $('#input');
  const text = input.value.trim();
  if (!text && !attachedFiles.length) return;
  const conv = ensureConv();
  const meta = modelMeta(conv.model, providerOf(conv));
  if (attachedFiles.some((f) => f.kind === 'image') && meta.vision === false) {
    showError('Le modèle ' + conv.model + ' ne semble pas accepter les images. Choisis un modèle « vision » dans le sélecteur.');
    return;
  }
  conv.messages.push({ role: 'user', content: text, attachments: attachedFiles.slice() });
  if (conv.title === 'Nouvelle conversation' && text) conv.title = text.slice(0, 60);
  conv.updatedAt = Date.now();
  input.value = ''; autoGrow(input);
  clearAttachment();
  /* ✅ Rendu léger + génération immédiate : on évite renderAll() complet
     et on repousse la sauvegarde lourde (base64) après l'envoi. */
  renderMessages();
  renderModelButton();
  renderConvList();
  generate();
  setTimeout(() => saveConversations(), 0); /* sauvegarde sans bloquer l'envoi */
}
function clearAttachment() {
  attachedFiles.length = 0;
  $('#attach-preview').hidden = true;
  $('#attach-preview').innerHTML = '';
  $('#file-input').value = '';
}
function clearSideAttachment() {
  sideAttachedFiles.length = 0;
  $('#side-attach-preview').hidden = true;
  $('#side-attach-preview').innerHTML = '';
  $('#side-file-input').value = '';
}
function exportConversation(convArg) {
  const conv = convArg || activeConv();
  if (!conv || !conv.messages.length) { showError('Rien à exporter : cette conversation est vide.'); return; }
  let md = '# ' + conv.title + '\n\nExporté le ' + new Date().toLocaleString('fr-FR') + '\n';
  for (const m of conv.messages) {
    if (m.role === 'notice') { md += '\n_' + m.content + '_\n'; continue; }
    md += '\n## ' + (m.role === 'user' ? 'Toi' : 'Landry AI' + (m.model ? ' · ' + (!GUEST_MODE && m.provider ? providerInfo(m.provider).name + ' · ' : '') + m.model : '')) + '\n\n';
    const atts = attachmentsOf(m);
    if (atts.length) {
      md += atts.map((a) => '_(pièce jointe : ' + a.name +
        (a.size ? ', ' + fmtBytes(a.size) : '') + ')_').join('\n') + '\n\n';
      for (const a of atts) {
        if (a.kind === 'text' && a.text) {
          md += '**' + a.name + '**\n\n```\n' + a.text + '\n```\n\n';
        }
      }
    }
    if (m.reasoning) md += '<details><summary>Raisonnement</summary>\n\n' + m.reasoning + '\n\n</details>\n\n';
    md += (m.content || '') + '\n';
    if (m.usage) md += '\n_' + fmtInt(m.usage.total) + ' tokens' +
      (typeof m.cost === 'number' ? ' · ≈ ' + fmtCost(m.cost) : '') + '_\n';
  }
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = conv.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------------- Chat latéral ---------------- */
function renderSide() {
  const conv = activeConv();
  const box = $('#side-messages');
  if (!box) return;
  const side = conv ? ensureSide(conv) : { messages: [] };
  if (!side.messages.length) {
    box.innerHTML = '<div class="side-empty"><span class="bubble-ico" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5Z"/><circle cx="8" cy="11.5" r="1" fill="currentColor" stroke="none"/><circle cx="12.5" cy="11.5" r="1" fill="currentColor" stroke="none"/><circle cx="17" cy="11.5" r="1" fill="currentColor" stroke="none"/></svg></span>' +
      '<p>Posez une question pour explorer<br>le contexte de cette session.</p></div>';
    return;
  }
  box.innerHTML = side.messages.map((m) => {
    if (m.role === 'user') {
      const atts = attachmentsOf(m);
      const imgs = atts.filter((a) => a.kind === 'image')
        .map((a) => '<img class="attached" src="' + a.dataUrl + '" alt="' + esc(a.name || 'Image jointe') +
          '" style="max-width:220px;max-height:180px;border-radius:11px;display:block;margin-bottom:7px">').join('');
      const chips = atts.filter((a) => a.kind !== 'image')
        .map((a) => '<span class="att-chip"><span class="att-ico" aria-hidden="true">' + ICO_FILE + '</span>' +
          '<span class="att-name">' + esc(a.name) + '</span></span>').join('');
      return '<div class="side-msg user">' + imgs + chips +
        esc(m.content || '').replace(/\n/g, '<br>') + '</div>';
    }
    return '<div class="side-msg assistant">' + contentWithReasoning(m) +
      '<div class="side-meta">' + metaBadges(m) + '</div></div>';
  }).join('');
  requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
}
function showSideError(text, retryFn) {
  const b = $('#side-error');
  b.innerHTML = '<span style="flex:1">' + esc(text) + '</span>' +
    (retryFn ? '<button class="btn-ghost small" id="side-err-retry">Réessayer</button>' : '') +
    '<button class="btn-ghost small" id="side-err-close">Fermer</button>';
  b.hidden = false;
  $('#side-err-close').addEventListener('click', () => { b.hidden = true; });
  if (retryFn) $('#side-err-retry').addEventListener('click', () => { b.hidden = true; retryFn(); });
}
function sideContextMessages(conv) {
  const main = conv.messages.filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-24)
    .map((m) => (m.role === 'user' ? 'Utilisateur : ' : 'Assistant' +
      (m.model ? ' (' + m.model + ')' : '') + ' : ') + String(m.content || '').slice(0, 4000))
    .join('\n\n');
  const system = 'Tu es le chat latéral de Landry AI. Réponds en français aux questions sur la ' +
    'conversation principale ci-dessous et son contexte. Sois précis et concis. Si la réponse ' +
    'n’est pas dans le contexte, dis-le clairement.\n\n--- Conversation principale : ' +
    conv.title + ' ---\n' + (main || '(conversation principale encore vide)');
  const messages = [{ role: 'system', content: system }];
  for (const m of ensureSide(conv).messages) {
    if (m.role === 'user') {
      const atts = attachmentsOf(m);
      messages.push({ role: 'user',
        content: atts.length ? messageParts(m, atts, 'Décris ces pièces jointes.') : (m.content || '') });
    } else if (m.role === 'assistant' && m.content) {
      messages.push({ role: m.role, content: m.content });
    }
  }
  return messages;
}
function makeSidePaint(assistant) {
  return () => {
    const els = document.querySelectorAll('#side-messages .side-msg.assistant');
    const el = els[els.length - 1]; if (!el) return;
    el.innerHTML = (assistant.content
        ? contentWithReasoning(assistant, true)
        : reasoningHtml(assistant.reasoning, true) +
          '<span class="typing" aria-label="Le modèle réfléchit"><i></i><i></i><i></i></span>') +
      '<div class="side-meta">' + metaBadges(assistant) + '</div>';
    const box = $('#side-messages'); box.scrollTop = box.scrollHeight;
  };
}
function buildSideContinuationPayload(conv, side, assistant) {
  const idx = side.messages.indexOf(assistant);
  const payload = { model: side.model, stream: true,
    messages: sideContextMessages({ ...conv, side: { ...side,
      messages: side.messages.slice(0, idx === -1 ? side.messages.length : idx) } }) };
  if (typeof conv.temperature === 'number') payload.temperature = conv.temperature;
  payload.reasoning_effort = side.effort === 'ultra' ? 'high' : (side.effort || 'high');
  if (assistant.content) {
    payload.messages.push({ role: 'assistant', content: assistant.content });
    payload.messages.push({ role: 'user', content: 'Continue très exactement à partir d’où tu t’es arrêté ci-dessus, ' +
      'sans rien répéter de ce qui précède et sans le signaler, comme si tu n’avais jamais été interrompu.' });
  } else if (assistant.reasoning) {
    payload.messages.push({ role: 'user', content: 'Ta réflexion sur ma question précédente a été interrompue ' +
      'avant toute réponse. Voici exactement où tu en étais :\n\n' + assistant.reasoning +
      '\n\nReprends et termine cette réflexion à partir de ce point précis (ne la recommence pas depuis le ' +
      'début), puis donne ta réponse finale.' });
  }
  return payload;
}
async function runGenerateSide(conv, side, assistant, info, key, prov, payload) {
  const paint = makeSidePaint(assistant);
  try {
    await streamIntoAssistant(info, key, prov, payload, sideAbortCtrl.signal, assistant, paint);
  } catch (e) {
    if (e.name === 'AbortError') {
      assistant.content = assistant.content || '_(génération arrêtée)_';
      assistant.incomplete = false;
    } else if (assistant.content || assistant.reasoning) {
      assistant.incomplete = true;
      saveConversations(); renderSide();
      showSideError((e.message || 'Erreur inconnue pendant la génération latérale.') +
        ' Ce qui a déjà été généré est conservé : « Réessayer » va continuer exactement où ça s’est arrêté, pas tout refaire.',
        () => resumeGenerateSide(conv, side, assistant, info, key, prov));
      finishSideStreaming();
      return;
    } else {
      side.messages = side.messages.filter((m) => m !== assistant);
      saveConversations(); renderSide();
      showSideError(e.message || 'Erreur inconnue pendant la génération latérale.', () => generateSide());
      finishSideStreaming();
      return;
    }
  }
  assistant.incomplete = false;
  const meta = modelMeta(assistant.model, assistant.provider);
  if (assistant.usage && meta.priceIn != null && meta.priceOut != null) {
    assistant.cost = (assistant.cost || 0) + (assistant.usage.prompt * meta.priceIn + assistant.usage.completion * meta.priceOut) / 1e6;
    sessionTokens += assistant.usage.total; sessionCost += (assistant.usage.prompt * meta.priceIn + assistant.usage.completion * meta.priceOut) / 1e6;
  } else if (assistant.usage) {
    sessionTokens += assistant.usage.total;
  }
  saveConversations(); renderSide(); renderSession();
  if (GUEST_MODE) guestHeartbeat();
  finishSideStreaming();
}
async function resumeGenerateSide(conv, side, assistant, info, key, prov) {
  if (sideStreaming) return;
  $('#side-error').hidden = true;
  sideStreaming = true;
  sideAbortCtrl = new AbortController();
  $('#side-send').hidden = true; $('#side-stop').hidden = false;
  renderSide();
  makeSidePaint(assistant)();
  await runGenerateSide(conv, side, assistant, info, key, prov, buildSideContinuationPayload(conv, side, assistant));
}
async function generateSide() {
  const conv = activeConv();
  if (!conv || sideStreaming) return;
  const side = ensureSide(conv);
  const prov = side.provider;
  const info = providerInfo(prov);
  const key = getKey(prov);
  if (!GUEST_MODE && !accessList.length) {
    showSideError('Ajoute d’abord un accès API : carte « Mes accès API » en bas à gauche.');
    openModal('#settings-modal'); renderAccessList();
    return;
  }
  if (!GUEST_MODE && !key) {
    showSideError('Ajoute d’abord ta clé API pour « ' + info.name + ' » : carte « Mes accès API » en bas à gauche.');
    openModal('#settings-modal'); renderAccessList();
    return;
  }
  if (!side.model) {
    showSideError(GUEST_MODE
      ? 'Choisis d’abord un modèle autorisé pour le chat latéral.'
      : 'Choisis d’abord un modèle pour « ' + info.name + ' » pour le chat latéral.');
    modalProvider = prov; modelTarget = 'side';
    openModal('#model-modal'); renderProviderTabs(); renderModelList();
    return;
  }
  $('#side-error').hidden = true;
  sideStreaming = true;
  sideAbortCtrl = new AbortController();
  $('#side-send').hidden = true; $('#side-stop').hidden = false;
  const assistant = { role: 'assistant', content: '', reasoning: '', provider: prov, model: side.model };
  side.messages.push(assistant);
  renderSide();
  makeSidePaint(assistant)();
  const payload = { model: side.model, stream: true,
    messages: sideContextMessages({ ...conv, side: { ...side, messages: side.messages.slice(0, -1) } }) };
  if (typeof conv.temperature === 'number') payload.temperature = conv.temperature;
  payload.reasoning_effort = side.effort === 'ultra' ? 'high' : (side.effort || 'high');
  await runGenerateSide(conv, side, assistant, info, key, prov, payload);
}
function finishSideStreaming() {
  sideStreaming = false; sideAbortCtrl = null;
  $('#side-send').hidden = false; $('#side-stop').hidden = true;
  notifyGenerationDone('Chat latéral terminé', 'La réponse du chat latéral est prête.');
}
function sendSideMessage() {
  if (sideStreaming) return;
  const input = $('#side-input');
  const text = input.value.trim();
  if (!text && !sideAttachedFiles.length) return;
  const conv = ensureConv();
  const side = ensureSide(conv);
  const meta = modelMeta(side.model, side.provider);
  if (sideAttachedFiles.some((f) => f.kind === 'image') && meta.vision === false) {
    showSideError('Le modèle latéral ' + side.model + ' ne semble pas accepter les images. Choisis un modèle « vision ».');
    return;
  }
  side.messages.push({ role: 'user', content: text, attachments: sideAttachedFiles.slice() });
  input.value = ''; autoGrow(input);
  clearSideAttachment();
  saveConversations(); renderSide();
  generateSide();
}

/* ---------------- Dictée vocale ---------------- */
function dictate(inputEl, btn) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { showError('Dictée vocale non disponible dans ce navigateur.'); return; }
  const rec = new SR();
  rec.lang = 'fr-FR'; rec.interimResults = false;
  btn.classList.add('listening');
  rec.onresult = (e) => {
    const txt = e.results[0][0].transcript;
    inputEl.value = (inputEl.value ? inputEl.value + ' ' : '') + txt;
    autoGrow(inputEl); inputEl.focus();
  };
  rec.onend = () => btn.classList.remove('listening');
  rec.onerror = () => btn.classList.remove('listening');
  try { rec.start(); } catch { btn.classList.remove('listening'); }
}

/* ---------------- Modals / sidebar ---------------- */
function openModal(sel) { $(sel).hidden = false; }
function closeModal(sel) { $(sel).hidden = true; }
const LS_SIDEBAR_COLLAPSED = 'landry_ai_sidebar_collapsed';
function isMobileSidebar() { return window.matchMedia('(max-width: 900px)').matches; }
function syncSidebarControls() {
  const sidebar = $('#sidebar');
  const expanded = isMobileSidebar()
    ? sidebar.classList.contains('open')
    : !document.body.classList.contains('sidebar-collapsed');
  for (const id of ['#btn-open-sidebar', '#btn-close-sidebar']) {
    const button = $(id);
    if (button) button.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  }
  const openButton = $('#btn-open-sidebar');
  if (openButton) {
    openButton.setAttribute('aria-label', expanded
      ? 'Masquer la barre latérale' : 'Afficher la barre latérale');
  }
}
function setSidebarCollapsed(collapsed, persist) {
  document.body.classList.toggle('sidebar-collapsed', Boolean(collapsed));
  if (persist !== false) {
    try { localStorage.setItem(LS_SIDEBAR_COLLAPSED, collapsed ? '1' : '0'); } catch { /* mémoire seulement */ }
  }
  syncSidebarControls();
}
function openSidebar() {
  if (isMobileSidebar()) {
    $('#sidebar').classList.add('open');
    $('#scrim').hidden = false;
    syncSidebarControls();
  } else {
    setSidebarCollapsed(false);
  }
}
function closeSidebar() {
  if (isMobileSidebar()) {
    $('#sidebar').classList.remove('open');
    if (!$('#side-panel').classList.contains('open')) $('#scrim').hidden = true;
    syncSidebarControls();
  } else {
    setSidebarCollapsed(true);
  }
}
function toggleSidebar() {
  if (isMobileSidebar()) {
    if ($('#sidebar').classList.contains('open')) closeSidebar();
    else openSidebar();
  } else {
    setSidebarCollapsed(!document.body.classList.contains('sidebar-collapsed'));
  }
}
function closeSidebarMobile() {
  $('#sidebar').classList.remove('open');
  $('#side-panel').classList.remove('open');
  $('#scrim').hidden = true;
  syncSidebarControls();
}
function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 240) + 'px';
}

/* ---------------- Événements ---------------- */
function init() {
  if (!conversations.length) { 
	setupNotifications();  
      /* ✅ NOUVEAU : bouton explicite pour demander la permission de notification.
     Les navigateurs exigent un clic utilisateur pour afficher la popup,
     la demande automatique au chargement est souvent bloquée. */
  if ('Notification' in window && Notification.permission === 'default') {
    const banner = document.createElement('div');
    banner.id = 'notif-banner';
    banner.style.cssText = 'position:fixed;bottom:20px;right:20px;background:var(--panel,#10131c);' +
      'border:1px solid var(--line,#242938);border-radius:14px;padding:16px;z-index:200;' +
      'max-width:300px;box-shadow:0 8px 30px rgba(0,0,0,.4);font-size:13.5px';
    banner.innerHTML =
      '<p style="margin:0 0 12px;line-height:1.4">🔔 <strong>Être notifié ?</strong><br>' +
      '<span style="color:var(--muted,#8a90a8);font-size:12.5px">Reçois une alerte quand une réponse est terminée, même si l’onglet est en arrière-plan.</span></p>' +
      '<div style="display:flex;gap:8px">' +
      '<button id="btn-notif-yes" class="btn primary small" style="flex:1">Activer</button>' +
      '<button id="btn-notif-no" class="btn small" style="flex:1">Plus tard</button>' +
      '</div>';
    document.body.appendChild(banner);

    document.getElementById('btn-notif-yes').addEventListener('click', async () => {
      const granted = await requestNotificationPermission();
      toast(granted ? '✅ Notifications activées.' : 'Notifications non autorisées.');
      banner.remove();
    });
    document.getElementById('btn-notif-no').addEventListener('click', () => {
      banner.remove();
    });
  }
    const conv = { id: uid(), title: 'Nouvelle conversation', provider: activeProvider,
      model: defaultModelFor(activeProvider), system: '',
      temperature: 0.7, maxTokens: '', reasoningEffort: 'high', messages: [],
      side: { provider: activeProvider, model: defaultModelFor(activeProvider),
        effort: 'ultra', messages: [] },
      createdAt: Date.now(), updatedAt: Date.now() };
    conversations = [conv]; activeId = conv.id; saveConversations();
  }
  applyGuestUi();
  try {
    setSidebarCollapsed(localStorage.getItem(LS_SIDEBAR_COLLAPSED) === '1', false);
  } catch { syncSidebarControls(); }
  renderAll();
  clearAccessForm();

  $('#btn-new').addEventListener('click', () => { newConversation(); closeSidebarMobile(); });
  $('#conv-search').addEventListener('input', renderConvList);
  $('#btn-open-sidebar').addEventListener('click', toggleSidebar);
  $('#btn-close-sidebar').addEventListener('click', closeSidebar);
  $('#scrim').addEventListener('click', closeSidebarMobile);

  /* Bouton « Copier » des blocs de code */
  document.addEventListener('click', async (event) => {
    const button = event.target.closest && event.target.closest('.copy-code');
    if (!button || button.disabled) return;
    let source = '';
    try { source = decodeURIComponent(button.dataset.copySource || ''); }
    catch { source = button.closest('.code-block')?.querySelector('code')?.textContent || ''; }
    const old = button.innerHTML;
    button.disabled = true;
    try {
      await copyTextExact(source);
      button.innerHTML = '✓ Copié';
    } catch {
      button.innerHTML = '⚠ Copie impossible';
      showError('Copie impossible ici. Sélectionne le code à la main puis Ctrl+C.');
    }
    setTimeout(() => { button.innerHTML = old; button.disabled = false; }, 1400);
  });

  const openModelPicker = async (target) => {
    modelTarget = target;
    const conv = activeConv();
    modalProvider = target === 'side' && conv ? sideProviderOf(conv)
      : (conv ? providerOf(conv) : activeProvider);
    renderProviderTabs();
    openModal('#model-modal'); renderModelList();
    if (GUEST_MODE && !guestModelsLive) {
      try { await fetchGuestModels(); renderModelButton(); } catch { /* erreur dans la modale */ }
      renderModelList();
    } else if (!GUEST_MODE && getKey(modalProvider) && !liveByProvider[modalProvider]) {
      try { await fetchModels(modalProvider); renderModelButton(); } catch { /* erreur dans la modale */ }
      renderModelList();
    }
  };
  $('#model-btn').addEventListener('click', () => openModelPicker('main'));
  $('#side-model-btn').addEventListener('click', () => openModelPicker('side'));

  const switchProvider = async (target, prov) => {
    if (GUEST_MODE) return;
    const conv = ensureConv();
    if (target === 'side') {
      const side = ensureSide(conv);
      if (side.provider !== prov) {
        side.provider = prov;
        side.model = defaultModelFor(prov);
      }
    } else {
      const oldProv = providerOf(conv);
      if (oldProv !== prov) {
        if (conv.messages.some((x) => x.role !== 'notice')) {
          conv.messages.push({ role: 'notice', content: 'Changement d’accès  ' +
            providerInfo(oldProv).name + '  →  ' + providerInfo(prov).name });
        }
        conv.provider = prov;
        conv.model = defaultModelFor(prov);
        activeProvider = prov; localStorage.setItem(LS_ACTIVE_ACCESS, prov);
      }
    }
    conv.updatedAt = Date.now();
    saveConversations(); renderAll();
    if (getKey(prov) && !liveByProvider[prov]) {
      try { await fetchModels(prov); } catch (e) { showError(e.message); }
      if (target === 'side') {
        const side = ensureSide(conv);
        if (side.provider === prov && !side.model) side.model = defaultModelFor(prov);
      } else if (providerOf(conv) === prov && !conv.model) {
        conv.model = defaultModelFor(prov);
      }
      saveConversations(); renderAll();
    }
  };
  $('#provider-select').addEventListener('change', (e) => switchProvider('main', e.target.value));
  $('#side-provider-select').addEventListener('change', (e) => switchProvider('side', e.target.value));
  $('#model-search').addEventListener('input', renderModelList);
  $('#family-filter').addEventListener('change', renderModelList);
  document.querySelectorAll('[data-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('[data-filter]').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active'); modelFilter = chip.dataset.filter; renderModelList();
    });
  });
  $('#btn-refresh-models').addEventListener('click', async () => {
    if (GUEST_MODE) {
      try { await fetchGuestModels(); renderModelList(); renderModelButton(); }
      catch (e) { renderModelList(); showError(e.message); }
      return;
    }
    if (!modalProvider || !getKey(modalProvider)) {
      showError('Ajoute d’abord une clé pour cet accès dans « Mes accès API ».');
      return;
    }
    try { await fetchModels(modalProvider); renderModelList(); renderModelButton(); }
    catch (e) { renderModelList(); showError(e.message); }
  });

  $('#btn-settings').addEventListener('click', () => { if (GUEST_MODE) return; clearAccessForm(); openModal('#settings-modal'); renderAccessList(); });
  $('#btn-save-access').addEventListener('click', async () => {
    const name = $('#access-name-input').value.trim();
    const base = $('#access-base-input').value.trim();
    const keyTyped = $('#access-key-input').value.trim();
    const proxy = $('#access-proxy-input').checked;
    const status = $('#access-status');
    if (!name) { status.textContent = 'Donne un nom à cet accès.'; return; }
    if (!proxy && !base) { status.textContent = 'Indique l’URL de base de l’API (ex. https://exemple.com/v1).'; return; }
    let entry = editingAccessId ? accessById(editingAccessId) : null;
    const isNew = !entry;
    if (isNew) entry = { id: uid() };
    entry.name = name;
    entry.base = base;
    entry.proxy = proxy;
    if (keyTyped) entry.key = keyTyped;
    else if (!entry.key) entry.key = '';
    if (isNew) accessList.push(entry);
    saveAccessList();
    if (!activeProvider) { activeProvider = entry.id; localStorage.setItem(LS_ACTIVE_ACCESS, activeProvider); }
    status.textContent = 'Accès enregistré. Test en cours…';
    try {
      const n = await testAccessFields(base, entry.key, proxy);
      status.textContent = 'Clé valide ✓ — ' + n + ' modèles accessibles avec « ' + name + ' ».';
      await fetchModels(entry.id).catch(() => {});
    } catch (e) { status.textContent = 'Enregistré, mais : ' + e.message; }
    renderAccessList(); renderWelcome(); renderModelButton(); renderConvList(); renderProviderSelects();
    clearAccessForm();
  });
  $('#btn-test-access').addEventListener('click', async () => {
    const base = $('#access-base-input').value.trim();
    const proxy = $('#access-proxy-input').checked;
    const keyTyped = $('#access-key-input').value.trim();
    const existing = editingAccessId ? accessById(editingAccessId) : null;
    const key = keyTyped || (existing ? existing.key : '');
    const status = $('#access-status');
    if (!key) { status.textContent = 'Colle une clé à tester.'; return; }
    status.textContent = 'Test en cours…';
    try {
      const n = await testAccessFields(base, key, proxy);
      status.textContent = 'Clé valide ✓ — ' + n + ' modèles accessibles.';
    } catch (e) { status.textContent = e.message; }
  });
  $('#btn-cancel-access').addEventListener('click', clearAccessForm);

  $('#btn-conv-settings').addEventListener('click', () => {
    const conv = ensureConv();
    $('#sys-prompt').value = conv.system || '';
    $('#temp').value = conv.temperature;
    $('#temp-out').textContent = String(conv.temperature).replace('.', ',');
    $('#max-tokens').value = conv.maxTokens || '';
    $('#reasoning-effort').value = conv.reasoningEffort || '';
    openModal('#conv-modal');
  });
  $('#temp').addEventListener('input', (e) => { $('#temp-out').textContent = e.target.value.replace('.', ','); });
  $('#btn-save-conv').addEventListener('click', () => {
    const conv = ensureConv();
    conv.system = $('#sys-prompt').value;
    conv.temperature = Number($('#temp').value);
    conv.maxTokens = $('#max-tokens').value;
    conv.reasoningEffort = $('#reasoning-effort').value;
    saveConversations(); renderModelButton(); closeModal('#conv-modal');
  });

  $('#btn-export').addEventListener('click', () => exportConversation());
  $('#btn-send').addEventListener('click', sendMessage);
  $('#btn-stop').addEventListener('click', () => { if (abortCtrl) abortCtrl.abort(); });

    /* Chat principal : Entrée = envoyer, Ctrl/Cmd + Entrée = nouvelle ligne */
  const input = $('#input');
  input.addEventListener('input', () => autoGrow(input));
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const start = input.selectionStart;
      const end = input.selectionEnd;
      input.value = input.value.slice(0, start) + '\n' + input.value.slice(end);
      input.selectionStart = input.selectionEnd = start + 1;
      autoGrow(input);
    } else {
      e.preventDefault();
      sendMessage();
    }
  });

  /* Pièces jointes — chat principal */
  $('#btn-attach').addEventListener('click', () => $('#file-input').click());
  $('#file-input').addEventListener('change', (e) => {
    addFiles(e.target.files, 'main');
    e.target.value = '';
  });

  document.querySelectorAll('.modal').forEach((modal) => {
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.hidden = true; });
    modal.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => { modal.hidden = true; }));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal').forEach((m) => { m.hidden = true; });
      closeSidebarMobile();
    }
  });

  $('#access-badge').addEventListener('click', () => { if (GUEST_MODE) return; clearAccessForm(); openModal('#settings-modal'); renderAccessList(); });
  $('#effort-select').addEventListener('change', (e) => {
    const conv = ensureConv(); conv.reasoningEffort = e.target.value; saveConversations();
  });
  $('#side-effort').addEventListener('change', (e) => {
    const conv = ensureConv(); ensureSide(conv).effort = e.target.value; saveConversations();
  });
  $('#btn-mic').addEventListener('click', (e) => dictate($('#input'), e.currentTarget));
  $('#side-mic').addEventListener('click', (e) => dictate($('#side-input'), e.currentTarget));

  /* Chat latéral : Entrée = envoyer, Ctrl/Cmd + Entrée = nouvelle ligne */
  const sideInput = $('#side-input');
  sideInput.addEventListener('input', () => autoGrow(sideInput));
  sideInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.ctrlKey || e.metaKey) {
      /* Ctrl/Cmd + Entrée : insère une nouvelle ligne */
      e.preventDefault();
      const start = sideInput.selectionStart;
      const end = sideInput.selectionEnd;
      sideInput.value = sideInput.value.slice(0, start) + '\n' + sideInput.value.slice(end);
      sideInput.selectionStart = sideInput.selectionEnd = start + 1;
      autoGrow(sideInput);
    } else {
      /* Entrée seule : envoie le message */
      e.preventDefault();
      sendSideMessage();
    }
  });
  $('#side-send').addEventListener('click', sendSideMessage);

  /* Pièces jointes — chat latéral */
  $('#side-attach').addEventListener('click', () => $('#side-file-input').click());
  $('#side-file-input').addEventListener('change', (e) => {
    addFiles(e.target.files, 'side');
    e.target.value = '';
  });

  $('#side-stop').addEventListener('click', () => { if (sideAbortCtrl) sideAbortCtrl.abort(); });

  const sidePanel = $('#side-panel');
  $('#btn-toggle-side').addEventListener('click', () => {
    sidePanel.classList.toggle('open');
    $('#scrim').hidden = !sidePanel.classList.contains('open');
  });
  $('#btn-close-side').addEventListener('click', () => {
    sidePanel.classList.remove('open'); $('#scrim').hidden = true;
  });
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    document.body.classList.add('resizing');
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { document.body.classList.remove('resizing'); renderModelButton(); syncSidebarControls(); }, 160);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
      e.preventDefault(); newConversation(); closeSidebarMobile();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault(); toggleSidebar();
    }
  });

  if (GUEST_MODE) {
    const loginForm = $('#guest-login-form');
    if (loginForm) loginForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const errorEl = $('#guest-login-error');
      if (errorEl) errorEl.textContent = '';
      try {
        const data = await guestJson('/api/guest/login', {
          method: 'POST',
          body: JSON.stringify({ code: $('#guest-code').value }),
        });
        $('#guest-code').value = '';
        await afterGuestLogin(data);
      } catch (error) {
        if (errorEl) errorEl.textContent = error.message;
      }
    });
    const logoutBtn = $('#btn-guest-logout');
    if (logoutBtn) logoutBtn.addEventListener('click', async () => {
      try { await guestJson('/api/guest/logout', { method: 'POST', body: '{}' }); } catch { /* session locale fermée */ }
      stopGuestHeartbeat();
      guestProfile = null;
      renderGuestQuota(null);
      guestModelsLive = false;
      showGuestLogin('');
      closeSidebarMobile();
    });
    /* Lien d’invitation du type /invite?code=XXXX : connexion automatique. */
    const urlCode = new URLSearchParams(window.location.search).get('code');
    if (urlCode) {
      history.replaceState(null, '', window.location.pathname);
      guestJson('/api/guest/login', { method: 'POST', body: JSON.stringify({ code: urlCode }) })
        .then((data) => afterGuestLogin(data))
        .catch((error) => { checkGuestSession(); showGuestLogin(error.message || ''); });
    } else {
      checkGuestSession();
    }
  } else {
    for (const a of accessList) {
      if (getKey(a.id)) fetchModels(a.id)
        .then(() => { renderModelButton(); renderConvList(); })
        .catch(() => { renderModelButton(); });
    }
  }
}

/* ---------------- Service worker (PWA) ---------------- */
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* PWA optionnelle */ });
  });
}

document.addEventListener('DOMContentLoaded', init);
