const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
export const isLoopback = (url) => LOOPBACK.includes(new URL(url).hostname);

function site(name, raw) {
  if (!raw) return '';
  const url = new URL(raw);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/')
    throw new Error(`${name} must be a plain site address such as https://ecod.anthroprime.com`);
  if (url.protocol !== 'https:' && !isLoopback(raw)) throw new Error(`${name} must use HTTPS.`);
  return url.origin;
}

/** Everything the site needs from the environment, checked once at start. */
export function readConfig(env, fallbackOrigin) {
  const origin = site('APP_ORIGIN', env.APP_ORIGIN || fallbackOrigin);
  if (!origin) throw new Error('Set APP_ORIGIN to the address of this site.');
  const secure = origin.startsWith('https:');
  const sessionKey = env.JOURNEY_SESSION_KEY || '';
  if (sessionKey ? !/^[a-f0-9]{64}$/i.test(sessionKey) : secure)
    throw new Error('Set JOURNEY_SESSION_KEY to 64 hexadecimal characters.');
  const serviceKey = env.JOURNEY_SERVICE_KEY || '';
  if (serviceKey && serviceKey.length < 32) throw new Error('JOURNEY_SERVICE_KEY needs at least 32 characters.');
  const google = env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? { id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET } : null;
  return {
    origin, secure, sessionKey, serviceKey, google,
    ecodUrl: site('ECOD_URL', env.ECOD_URL), lmsUrl: site('LMS_URL', env.LMS_URL),
    owners: String(env.ADMIN_EMAILS || '').split(',').map((s) => s.trim()).filter(Boolean),
    // A password-free admin button for trying the site on this computer only.
    devAdmin: env.DEV_ADMIN === '1' && isLoopback(origin) && env.NODE_ENV !== 'production',
  };
}
