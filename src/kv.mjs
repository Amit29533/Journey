import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { HttpError } from './errors.mjs';

/**
 * Small JSON key/value storage with compare-and-swap.
 * get(key) -> { value, etag } | null
 * put(key, value, etag | null) -> false when somebody else wrote first
 */
const safe = (key) => { if (!/^[a-z]+(\/[A-Za-z0-9-]{1,120})?$/.test(key)) throw new Error('Invalid storage key'); return key; };

export function memoryKv() {
  const rows = new Map();
  let n = 0;
  return {
    async get(key) { const r = rows.get(safe(key)); return r ? { value: JSON.parse(r.text), etag: r.etag } : null; },
    async put(key, value, etag) {
      if ((rows.get(safe(key))?.etag ?? null) !== (etag ?? null)) return false;
      rows.set(key, { text: JSON.stringify(value), etag: String(n += 1) });
      return true;
    },
  };
}

export function fileKv(dir) {
  const file = (key) => path.join(dir, `${safe(key)}.json`);
  const hash = (text) => createHash('sha256').update(text).digest('hex');
  const read = async (key) => {
    try { return await fs.readFile(file(key), 'utf8'); }
    catch (err) { if (err.code === 'ENOENT') return null; throw err; }
  };
  let queue = Promise.resolve();
  return {
    async get(key) { const text = await read(key); return text === null ? null : { value: JSON.parse(text), etag: hash(text) }; },
    put(key, value, etag) {
      const work = queue.then(async () => {
        const current = await read(key);
        if ((current === null ? null : hash(current)) !== (etag ?? null)) return false;
        const target = file(key), temp = `${target}.${randomUUID().slice(0, 8)}`;
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(temp, JSON.stringify(value));
        await fs.rename(temp, target);
        return true;
      });
      queue = work.catch(() => {});
      return work;
    },
  };
}

/**
 * Netlify Blobs. Hosted storage always reports an ETag, and `strict` refuses to
 * run without one, because one-time links rely on it. Netlify's local emulator
 * reports none, so there a write to an existing record is unconditional.
 */
export function blobKv(blobs, { strict = true } = {}) {
  return {
    async get(key) {
      const row = await blobs.getWithMetadata(safe(key), { type: 'json' });
      if (row && !row.etag && strict) throw new Error('Storage did not report a version for this record');
      return row ? { value: row.data, etag: row.etag || 'unversioned' } : null;
    },
    async put(key, value, etag) {
      const written = await blobs.setJSON(safe(key), value, etag === 'unversioned' ? {} : etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
      return written?.modified !== false;
    },
  };
}

/** Read, change, write; replays the change when another request got there first. */
export async function change(kv, key, fallback, fn) {
  for (let i = 0; i < 6; i += 1) {
    const row = await kv.get(key);
    const next = await fn(structuredClone(row?.value ?? fallback));
    if (next === undefined) return row?.value ?? fallback;
    if (await kv.put(key, next, row?.etag ?? null)) return next;
  }
  throw new HttpError(503, 'Several changes arrived at once. Please try again.');
}
export const read = async (kv, key, fallback) => (await kv.get(key))?.value ?? fallback;
