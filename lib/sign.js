// lib/sign.js
// Signature HMAC simple pour éviter toute dépendance JWT : on signe juste
// une chaîne (l'id de session) avec un secret, pour empêcher qu'un visiteur
// fabrique un faux cookie. L'état réel (quota, code utilisé…) vit dans Redis,
// jamais dans le cookie lui-même.
const crypto = require('crypto');

function sign(value, secret) {
  const h = crypto.createHmac('sha256', secret).update(value).digest('base64url');
  return value + '.' + h;
}

function unsign(signed, secret) {
  if (!signed || typeof signed !== 'string') return null;
  const idx = signed.lastIndexOf('.');
  if (idx === -1) return null;
  const value = signed.slice(0, idx);
  const sig = signed.slice(idx + 1);
  const expected = crypto.createHmac('sha256', secret).update(value).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return value;
}

function randomId(bytes) {
  return crypto.randomBytes(bytes || 16).toString('base64url');
}

// Code d'invitation court, facile à relire/taper : 8 caractères, sans caractères ambigus.
function randomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const buf = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) out += alphabet[buf[i] % alphabet.length];
  return out;
}

module.exports = { sign, unsign, randomId, randomCode };
