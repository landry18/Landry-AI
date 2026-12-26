// lib/guestSession.js
const { parseCookies, serializeCookie, clearCookie, appendSetCookie } = require('./cookies');
const { sign, unsign, randomId } = require('./sign');

const SECRET = process.env.SESSION_SECRET || 'dev-insecure-secret-change-me';
const COOKIE = 'gsess';
const MAX_AGE = 180 * 24 * 3600; // 180 jours : l'appareil reste reconnu même après une pause

function currentDeviceId(req) {
  const cookies = parseCookies(req);
  if (!cookies[COOKIE]) return null;
  return unsign(cookies[COOKIE], SECRET);
}
function setDeviceCookie(res, deviceId) {
  appendSetCookie(res, serializeCookie(COOKIE, sign(deviceId, SECRET), { maxAgeSeconds: MAX_AGE }));
}
function clearDeviceCookie(res) {
  appendSetCookie(res, clearCookie(COOKIE));
}
function newDeviceId() { return randomId(12); }

module.exports = { currentDeviceId, setDeviceCookie, clearDeviceCookie, newDeviceId };
