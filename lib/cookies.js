// lib/cookies.js
// Petites fonctions maison pour lire/écrire des cookies, sans dépendance externe.

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  });
  return out;
}

// options: { maxAgeSeconds, httpOnly=true, path='/' }
function serializeCookie(name, value, options) {
  const opts = options || {};
  const parts = [name + '=' + encodeURIComponent(value)];
  parts.push('Path=' + (opts.path || '/'));
  if (opts.maxAgeSeconds != null) parts.push('Max-Age=' + Math.floor(opts.maxAgeSeconds));
  if (opts.httpOnly !== false) parts.push('HttpOnly');
  parts.push('SameSite=Lax');
  if (process.env.NODE_ENV !== 'development') parts.push('Secure');
  return parts.join('; ');
}

function clearCookie(name) {
  return name + '=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax' +
    (process.env.NODE_ENV !== 'development' ? '; Secure' : '');
}

function appendSetCookie(res, cookieStr) {
  const prev = res.getHeader('Set-Cookie');
  if (!prev) return res.setHeader('Set-Cookie', cookieStr);
  res.setHeader('Set-Cookie', Array.isArray(prev) ? [...prev, cookieStr] : [prev, cookieStr]);
}

module.exports = { parseCookies, serializeCookie, clearCookie, appendSetCookie };
