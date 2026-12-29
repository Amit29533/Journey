export const MAX_BODY = 5_000_000;
export const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};
const SIGN_IN = new Set(['/api/login', '/api/password', '/api/password/open', '/api/google/callback']);

/** Attempts per address per minute. Per process, so best effort on a serverless host. */
export function createLimiter({ limit = 20, windowMs = 60_000, now = Date.now } = {}) {
  const seen = new Map();
  return (address) => {
    const t = now();
    for (const [k, e] of seen) if (e.until < t) seen.delete(k);
    const entry = seen.get(address) || { n: 0, until: t + windowMs };
    entry.n += 1; seen.set(address, entry);
    return entry.n > limit;
  };
}

/** Shared by server.mjs and the Netlify function: same-origin writes, limits and JSON. */
export async function handleApi({ method, url, headers, address, origin, limited, readBody, app }) {
  const no = (status, error, extra = {}) => ({ status, body: { error }, headers: extra });
  if (!['GET', 'POST'].includes(method)) return no(405, 'Method not allowed.');
  if (method === 'POST' && (headers.origin !== origin || headers['x-journey'] !== '1')) return no(403, 'Open this action from the journey site.');
  if (SIGN_IN.has(url.pathname) && limited(address || 'unknown')) return no(429, 'Too many attempts. Please wait a minute.', { 'retry-after': '60' });
  let body = {};
  if (method === 'POST') {
    const text = await readBody();
    if (text === null) return no(413, 'This file is too large. The limit is 5 MB.');
    try { body = text ? JSON.parse(text) : {}; } catch { return no(400, 'This request could not be read.'); }
  }
  return app({ method, path: url.pathname.slice(4), query: Object.fromEntries(url.searchParams), cookie: headers.cookie || '', body });
}
