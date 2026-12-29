import { HttpError } from './errors.mjs';

/**
 * Read-only clients for ECOD and the LMS. Every read answers
 * { state: 'ok' | 'off' | 'down', data } so one system being unavailable
 * never blanks the parts of a journey that came from the others.
 */
const LIST_TTL = 30_000;
const ID = /^[A-Za-z0-9_-]{1,150}$/;

export function createFeeds({ ecodUrl, lmsUrl, serviceKey, fetcher = fetch, now = Date.now }) {
  const cache = new Map();
  const get = async (name, base, path) => {
    if (!base || !serviceKey) return { state: 'off', data: null };
    try {
      const response = await fetcher(`${base}/api/integration/journey${path}`, {
        headers: { 'x-journey-key': serviceKey, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(9_000),
      });
      if (response.status === 404 && path.length > '/people'.length) return { state: 'ok', data: null };
      if (!response.ok) { console.warn(`[feeds] ${name} answered ${response.status}`); return { state: 'down', data: null }; }
      return { state: 'ok', data: await response.json() };
    } catch (err) { console.warn(`[feeds] ${name}: ${err.name}`); return { state: 'down', data: null }; }
  };
  const listed = async (name, base, path) => {
    const hit = cache.get(name);
    if (hit && now() - hit.at < LIST_TTL) return hit.result;
    const result = await get(name, base, path);
    if (result.state === 'ok') cache.set(name, { at: now(), result });
    return result;
  };
  return {
    ecodList: () => listed('ECOD', ecodUrl, '/people'),
    lmsList: () => listed('LMS', lmsUrl, ''),
    ecodPerson: (id) => (ID.test(id) ? get('ECOD', ecodUrl, `/people/${id}`) : { state: 'ok', data: null }),
    lmsPerson: (id) => (ID.test(id) ? get('LMS', lmsUrl, `/${id}`) : { state: 'ok', data: null }),
    /** Checks a candidate's ECOD password, then ends that ECOD session: this site keeps its own. */
    async ecodSignIn({ username, password, otp }) {
      if (!ecodUrl) throw new HttpError(503, 'ECOD sign-in is not connected yet.');
      const call = (path, options) => fetcher(`${ecodUrl}/api${path}`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12_000), ...options });
      let response, data;
      try {
        response = await call('/auth/login', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password, ...(otp ? { otp } : {}) }) });
        data = await response.json();
      } catch { throw new HttpError(503, 'ECOD is not answering right now. Please try again in a moment.'); }
      if (!response.ok) {
        if (response.status === 401 && /authenticator/i.test(data?.error || '')) throw new HttpError(401, 'Enter the code from your authenticator app.', 'OTP');
        if (response.status === 401) throw new HttpError(401, 'That ID and password do not match.');
        if (response.status === 429) throw new HttpError(429, 'Too many attempts. Please wait a few minutes and try again.');
        throw new HttpError(503, 'ECOD could not check this sign-in. Please try again.');
      }
      if (data.token) await call('/auth/logout', { headers: { authorization: `Bearer ${data.token}`, 'content-type': 'application/json' }, body: '{}' }).catch(() => {});
      return data.user || null;
    },
  };
}
