import { getStore } from '@netlify/blobs';
import { readConfig } from '../../src/config.mjs';
import { blobKv } from '../../src/kv.mjs';
import { createSessions } from '../../src/session.mjs';
import { createFeeds } from '../../src/feeds.mjs';
import { createGoogle } from '../../src/google.mjs';
import { createApp } from '../../src/app.mjs';
import { MAX_BODY, SECURITY_HEADERS, createLimiter, handleApi } from '../../src/gateway.mjs';

const limited = createLimiter();
const reply = (status, body, extra = {}) => {
  const { 'set-cookie': cookies = [], ...rest } = extra;
  const headers = new Headers({ ...SECURITY_HEADERS, 'strict-transport-security': 'max-age=31536000', 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8', ...rest });
  for (const cookie of cookies) headers.append('set-cookie', cookie);
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
};
// Previews and branch deploys never touch the live site's data.
const storeName = (context) => (!context || context === 'production' ? 'anthroprime-journey' : `anthroprime-journey-${String(context).replace(/[^a-z0-9-]/gi, '-')}`);

let ready;
export default async (req, context) => {
  const url = new URL(req.url);
  if (url.pathname === '/health') return reply(200, { ok: true, service: 'anthroprime-journey' });
  try {
    if (!ready) {
      const config = readConfig({ ...process.env, NODE_ENV: 'production' }, url.origin);
      ready = { config, app: createApp({ config, kv: blobKv(getStore({ name: storeName(context?.deploy?.context), consistency: 'strong' }), { strict: process.env.NETLIFY_DEV !== 'true' }),
        sessions: createSessions({ key: config.sessionKey, secure: config.secure }), feeds: createFeeds(config), google: config.google && createGoogle(config) }) };
    }
  } catch (err) {
    console.error('[journey] configuration', err.message);
    return reply(503, { error: 'This site is not configured yet. Check its environment variables and redeploy.' });
  }
  try {
    const result = await handleApi({
      method: req.method, url, headers: Object.fromEntries(req.headers), address: context?.ip, origin: ready.config.origin, limited, app: ready.app,
      async readBody() { const text = await req.text(); return Buffer.byteLength(text) > MAX_BODY ? null : text; },
    });
    return reply(result.status, result.body, result.headers);
  } catch (err) {
    console.error('[journey]', err.name, err.message);
    return reply(500, { error: 'Something went wrong here. Please try again.' });
  }
};
export const config = { path: ['/api/*', '/health'] };
