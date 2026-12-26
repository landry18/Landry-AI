'use strict';
const $ = (s) => document.querySelector(s);
let pollTimer = null;
let pollTimer2 = null;
let currentEnabled = true;
let codesCache = []; /* ✅ mémorise les codes pour la modale d'édition */

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.style.display = 'none'; }, 2600);
}

async function api(path, options) {
  const res = await fetch(path, Object.assign({
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
  }, options || {}));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data && data.error && data.error.message) || 'Erreur (' + res.status + ').');
    err.status = res.status;
    throw err;
  }
  return data;
}

function showLogin(message) {
  stopPolling();
  $('#dash').hidden = true;
  $('#login-screen').hidden = false;
  $('#err').textContent = message || '';
}
function showDash() {
  $('#login-screen').hidden = true;
  $('#dash').hidden = false;
}

function fmtDate(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}
function fmtInt(n) { return new Intl.NumberFormat('fr-FR').format(Math.round(n || 0)); }
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function shortId(id) { return String(id || '').slice(0, 8); }

async function loadStats() {
  let data;
  try { data = await api('/api/admin/stats'); }
  catch (e) { if (e.status === 401) showLogin(''); return; }
  currentEnabled = !!data.enabled;
  const card = $('#card-enabled');
  card.className = 'card ' + (currentEnabled ? 'on' : 'off');
  $('#v-enabled').textContent = currentEnabled ? 'Activé' : 'Coupé';
  $('#btn-toggle').textContent = currentEnabled ? 'Couper l’accès invité' : 'Réactiver l’accès invité';
  $('#v-online').textContent = fmtInt(data.onlineCount);
  $('#v-generating').textContent = fmtInt(data.generating);
  $('#v-devices').textContent = fmtInt(data.devicesUsed) + ' / ' + fmtInt(data.devicesMax);
  $('#v-messages').textContent = fmtInt(data.messagesToday);

  const body = $('#devices-body');
  body.innerHTML = (data.devices || []).map((d) => (
    '<tr>' +
    '<td><span class="pill ' + (d.online ? 'on' : 'off') + '"><i></i>' + (d.online ? 'En ligne' : 'Hors ligne') + '</span></td>' +
    '<td><code>' + esc(d.code) + '</code></td>' +
    '<td>' + esc(d.name || '—') + '</td>' +
    '<td>' + fmtDate(d.firstSeen) + '</td>' +
    '<td>' + fmtDate(d.lastSeen) + '</td>' +
    '<td>' + fmtInt(d.messagesTotal) + '</td>' +
    '<td>' + fmtInt(d.tokensUsedTotal) + '</td>' +
    '<td><button class="btn small danger" data-revoke="' + esc(d.id) + '">Révoquer</button></td>' +
    '</tr>'
  )).join('') || '<tr><td colspan="8" class="muted">Aucun invité pour l’instant.</td></tr>';

  body.querySelectorAll('[data-revoke]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Révoquer cet appareil ? Il devra se reconnecter avec un code valide.')) return;
      try { await api('/api/admin/revoke', { method: 'POST', body: JSON.stringify({ deviceId: btn.dataset.revoke }) }); toast('Appareil révoqué.'); loadStats(); }
      catch (e) { toast(e.message); }
    });
  });
}

async function loadCodes() {
  let data;
  try { data = await api('/api/admin/invites'); }
  catch (e) { if (e.status === 401) showLogin(''); return; }
  codesCache = data.codes || []; /* ✅ mémorise les codes pour la modale d'édition */
  const body = $('#codes-body');
  body.innerHTML = codesCache.map((c) => {
    const access = [c.access.standard ? 'Standard' : '', c.access.pro ? 'Pro' : ''].filter(Boolean).join(' + ');
    const quota = c.type === 'named' ? (c.tokenQuota > 0 ? fmtInt(c.tokenQuota) + ' tok.' : 'Illimité') : '—';
    return '<tr>' +
      '<td><code>' + esc(c.code) + '</code></td>' +
      '<td>' + (c.type === 'named' ? 'Nommé' : 'Commun') + '</td>' +
      '<td>' + esc(c.name || '—') + '</td>' +
      '<td>' + esc(access) + '</td>' +
      '<td>' + quota + '</td>' +
      '<td>' + fmtInt(c.devicesUsed) + ' / ' + fmtInt(c.maxDevices) + '</td>' +
      '<td><span class="pill ' + (c.enabled ? 'on' : 'off') + '"><i></i>' + (c.enabled ? 'Actif' : 'Coupé') + '</span></td>' +
      '<td>' +
        '<button class="btn small" data-link="' + esc(c.code) + '">Lien</button> ' +
        '<button class="btn small" data-edit-code="' + esc(c.code) + '">Modifier</button> ' +
        '<button class="btn small" data-toggle-code="' + esc(c.code) + '" data-enabled="' + c.enabled + '">' +
          (c.enabled ? 'Couper' : 'Activer') + '</button> ' +
        '<button class="btn small danger" data-delete-code="' + esc(c.code) + '">Supprimer</button>' +
      '</td>' +
      '</tr>';
  }).join('') || '<tr><td colspan="8" class="muted">Aucun code créé pour l’instant.</td></tr>';

  body.querySelectorAll('[data-link]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const link = location.origin + '/invite?code=' + btn.dataset.link;
      navigator.clipboard?.writeText(link).then(() => toast('Lien copié.')).catch(() => toast(link));
    });
  });
  /* ✅ NOUVEAU : bouton « Modifier » → ouvre la modale pré-remplie */
  body.querySelectorAll('[data-edit-code]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const code = codesCache.find((c) => c.code === btn.dataset.editCode);
      if (code) openEditCodeModal(code);
    });
  });
  body.querySelectorAll('[data-toggle-code]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const enabled = btn.dataset.enabled !== 'true';
      try {
        await api('/api/admin/invites', { method: 'PATCH', body: JSON.stringify({ code: btn.dataset.toggleCode, enabled }) });
        toast(enabled ? 'Code réactivé.' : 'Code coupé.');
        loadCodes();
      } catch (e) { toast(e.message); }
    });
  });
  body.querySelectorAll('[data-delete-code]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Supprimer définitivement ce code (' + btn.dataset.deleteCode + ') ? Les invités qui l’utilisent perdront l’accès.')) return;
      try {
        await api('/api/admin/invites', { method: 'DELETE', body: JSON.stringify({ code: btn.dataset.deleteCode }) });
        toast('Code supprimé.');
        loadCodes();
      } catch (e) { toast(e.message); }
    });
  });
}

/* ✅ NOUVEAU : ouvre la modale d'édition pré-remplie avec le code choisi */
function openEditCodeModal(code) {
  $('#ec-original-code').value = code.code;
  $('#ec-type').value = code.type || 'named';
  $('#ec-name').value = code.name || '';
  $('#ec-quota').value = code.tokenQuota || 0;
  $('#ec-devices').value = code.maxDevices || 1;
  $('#ec-models').value = (code.allowedModels || []).join(', ');
  $('#ec-standard').checked = !!(code.access && code.access.standard);
  $('#ec-pro').checked = !!(code.access && code.access.pro);
  $('#ec-status').textContent = '';
  $('#edit-code-modal').hidden = false;
}

/* ✅ NOUVEAU : envoie toutes les modifications au backend via PATCH */
async function saveEditedCode() {
  const original = $('#ec-original-code').value;
  const type = $('#ec-type').value;
  const name = $('#ec-name').value.trim();
  const tokenQuota = Number($('#ec-quota').value) || 0;
  const maxDevices = Number($('#ec-devices').value) || 1;
  const allowedModels = $('#ec-models').value.split(',').map((s) => s.trim()).filter(Boolean);
  const access = { standard: $('#ec-standard').checked, pro: $('#ec-pro').checked };

  const status = $('#ec-status');
  if (type === 'named' && !name) { status.textContent = 'Donne un nom au code nommé.'; return; }
  if (!access.standard && !access.pro) { status.textContent = 'Coche au moins un accès (Standard ou Pro).' ; return; }

  try {
    await api('/api/admin/invites', {
      method: 'PATCH',
      body: JSON.stringify({ code: original, type, name, tokenQuota, maxDevices, access, allowedModels }),
    });
    $('#edit-code-modal').hidden = true;
    toast('Code modifié.');
    loadCodes();
  } catch (e) {
    status.textContent = e.message;
  }
}

function startPolling() {
  stopPolling();
  const tick = () => { loadStats(); loadCodes(); };
  tick();
  pollTimer = setInterval(() => loadStats(), 5000);
  pollTimer2 = setInterval(() => loadCodes(), 15000);
}
function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  if (pollTimer2) clearInterval(pollTimer2);
  pollTimer = null; pollTimer2 = null;
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#err').textContent = '';
  try {
    await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: $('#login-password').value }) });
    $('#login-password').value = '';
    showDash();
    startPolling();
  } catch (e2) { $('#err').textContent = e2.message; }
});

$('#btn-logout').addEventListener('click', async () => {
  try { await api('/api/admin/logout', { method: 'POST', body: '{}' }); } catch { /* ignore */ }
  showLogin('');
});

$('#btn-toggle').addEventListener('click', async () => {
  try { await api('/api/admin/toggle', { method: 'POST', body: JSON.stringify({ enabled: !currentEnabled }) }); loadStats(); }
  catch (e) { toast(e.message); }
});

$('#invite-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const type = $('#f-type').value;
  const payload = {
    type,
    name: $('#f-name').value.trim(),
    tokenQuota: Number($('#f-quota').value) || 0,
    maxDevices: Number($('#f-maxdevices').value) || 1,
    access: { standard: $('#f-standard').checked, pro: $('#f-pro').checked },
    allowedModels: $('#f-allowed').value.split(',').map((s) => s.trim()).filter(Boolean),
  };
  try {
    const data = await api('/api/admin/invites', { method: 'POST', body: JSON.stringify(payload) });
    $('#new-link').hidden = false;
    $('#new-link-url').textContent = data.link;
    $('#copy-link').onclick = () => navigator.clipboard?.writeText(data.link).then(() => toast('Lien copié.'));
    $('#copy-code').onclick = () => navigator.clipboard?.writeText(data.code.code).then(() => toast('Code copié : ' + data.code.code));
    toast('Invitation créée.');
    loadCodes();
  } catch (e2) { toast(e2.message); }
});

/* ✅ NOUVEAU : branchement des boutons de la modale d'édition */
$('#ec-save').addEventListener('click', saveEditedCode);
$('#ec-cancel').addEventListener('click', () => { $('#edit-code-modal').hidden = true; });
$('#edit-code-modal').addEventListener('click', (e) => {
  if (e.target === $('#edit-code-modal')) $('#edit-code-modal').hidden = true;
});

/* Démarrage : on tente un appel protégé ; 401 → écran de connexion, sinon tableau de bord. */
(async () => {
  try { await api('/api/admin/stats'); showDash(); startPolling(); }
  catch (e) { showLogin(''); }
})();
