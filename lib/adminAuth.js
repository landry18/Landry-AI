// lib/adminAuth.js
const { parseCookies, serializeCookie, clearCookie, appendSetCookie } = require('./cookies');
const { sign, unsign } = require('./sign');

const SECRET = process.env.SESSION_SECRET || 'dev-insecure-secret-change-me';
const COOKIE = 'asess';
const MAX_AGE = 12 * 3600; // 12h : à retaper le mot de passe au-delà, par sécurité

function isAdmin(req) {
  const cookies = parseCookies(req);
  if (!cookies[COOKIE]) return false;
  const value = unsign(cookies[COOKIE], SECRET);
  if (!value || !value.startsWith('admin:')) return false;
  const expiresAt = Number(value.slice('admin:'.length));
  return Number.isFinite(expiresAt) && expiresAt > Date.now();
}
function setAdminCookie(res) {
  const value = 'admin:' + (Date.now() + MAX_AGE * 1000);
  appendSetCookie(res, serializeCookie(COOKIE, sign(value, SECRET), { maxAgeSeconds: MAX_AGE }));
}
function clearAdminCookie(res) {
  appendSetCookie(res, clearCookie(COOKIE));
}
function requireAdmin(req, res) {
  if (!isAdmin(req)) {
    res.status(401).json({ error: { message: 'Authentification admin requise.' } });
    return false;
  }
  return true;
}

module.exports = { isAdmin, setAdminCookie, clearAdminCookie, requireAdmin };
