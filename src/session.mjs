import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

export const SESSION_SECONDS = 12 * 60 * 60;

/** Encrypted, HttpOnly cookies. The browser never sees who or what is inside. */
export function createSessions({ key, secure }) {
  const secret = key ? Buffer.from(key, 'hex') : randomBytes(32);
  const cookieName = (kind) => `${secure ? '__Host-' : ''}journey-${kind}`;
  const cookie = (kind, value, age) =>
    `${cookieName(kind)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
  return {
    issue(kind, data, seconds = SESSION_SECONDS) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', secret, iv);
      cipher.setAAD(Buffer.from(kind));
      const body = Buffer.concat([cipher.update(JSON.stringify({ ...data, exp: Date.now() + seconds * 1000 }), 'utf8'), cipher.final()]);
      return cookie(kind, Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url'), seconds);
    },
    read(kind, header = '') {
      try {
        const name = `${cookieName(kind)}=`;
        const value = String(header).split(';').map((s) => s.trim()).find((s) => s.startsWith(name))?.slice(name.length);
        if (!value || value.length > 4000) return null;
        const bytes = Buffer.from(value, 'base64url');
        const decipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(0, 12));
        decipher.setAAD(Buffer.from(kind));
        decipher.setAuthTag(bytes.subarray(12, 28));
        const data = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
        return Number.isFinite(data.exp) && data.exp > Date.now() ? data : null;
      } catch { return null; }
    },
    clear: (kind) => cookie(kind, '', 0),
  };
}
