import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readConfig } from './src/config.mjs';
import { fileKv } from './src/kv.mjs';
import { createSessions } from './src/session.mjs';
import { createFeeds } from './src/feeds.mjs';
import { createGoogle } from './src/google.mjs';
import { createApp } from './src/app.mjs';
import { MAX_BODY, SECURITY_HEADERS, createLimiter, handleApi } from './src/gateway.mjs';

const port = Number(process.env.PORT || 3150);
const here = path.dirname(fileURLToPath(import.meta.url));
const config = readConfig(process.env, `http://127.0.0.1:${port}`);
const app = createApp({
  config, kv: fileKv(process.env.DATA_DIR || path.join(here, 'data')),
  sessions: createSessions({ key: config.sessionKey, secure: config.secure }),
  feeds: createFeeds(config), google: config.google && createGoogle(config),
});
const root = path.join(here, 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const limited = createLimiter();

const server = http.createServer(async (req, res) => {
  const send = (status, body, extra = {}) => {
    res.writeHead(status, { ...SECURITY_HEADERS, 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8', ...extra });
    res.end(body === null ? undefined : JSON.stringify(body));
  };
  try {
    const url = new URL(req.url, config.origin);
    if (url.pathname === '/health') return send(200, { ok: true, service: 'anthroprime-journey' });
    if (url.pathname.startsWith('/api/')) {
      const result = await handleApi({
        method: req.method, url, headers: req.headers, address: req.socket.remoteAddress, origin: config.origin, limited, app,
        async readBody() {
          const chunks = []; let size = 0;
          for await (const chunk of req) { size += chunk.length; if (size <= MAX_BODY) chunks.push(chunk); }
          return size > MAX_BODY ? null : Buffer.concat(chunks).toString('utf8');
        },
      });
      return send(result.status, result.body, result.headers);
    }
    if (!['GET', 'HEAD'].includes(req.method)) return send(405, { error: 'Method not allowed.' });
    const target = path.resolve(root, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, ''));
    if (!target.startsWith(root + path.sep) || !types[path.extname(target)]) return send(404, { error: 'File not found.' });
    const file = await fs.readFile(target);
    res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': types[path.extname(target)], 'cache-control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : file);
  } catch (err) {
    if (err.code === 'ENOENT' || err instanceof URIError) return send(404, { error: 'File not found.' });
    console.error('[http]', err.name, err.message);
    send(500, { error: 'Something went wrong here. Please try again.' });
  }
});
server.requestTimeout = 30_000;
server.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`Anthroprime Journey: ${config.origin}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
