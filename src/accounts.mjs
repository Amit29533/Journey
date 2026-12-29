import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { change, read } from './kv.mjs';
import { fail } from './errors.mjs';

const derive = promisify(scrypt);
const LINK_DAYS = 7, MAX_WRONG = 20, WINDOW = 10 * 60_000;
const sha = (v) => createHash('sha256').update(v).digest('hex');
const DECOY = { salt: '0'.repeat(32), hash: '0'.repeat(128) };
const same = (a, b) => { const x = Buffer.from(a, 'hex'), y = Buffer.from(b, 'hex'); return x.length === y.length && timingSafeEqual(x, y); };

/** Passwords for people who sign in with their ATS ID (no ECOD account needed). */
export function createAccounts({ kv, now = Date.now }) {
  const key = (atsId) => `acct/${atsId.toLowerCase()}`;
  const blank = { epoch: 1 };
  return {
    get: (atsId) => read(kv, key(atsId), null),
    async createLink(atsId, by) {
      const token = randomBytes(24).toString('base64url');
      const expires = now() + LINK_DAYS * 864e5;
      await change(kv, key(atsId), blank, (a) => ({ ...a, setup: { hash: sha(token), expires, by } }));
      return { token, expires_at: new Date(expires).toISOString() };
    },
    async checkLink(atsId, token) {
      const setup = (await read(kv, key(atsId), null))?.setup;
      if (!setup || typeof token !== 'string' || !same(sha(token), setup.hash) || setup.expires < now())
        fail(410, 'This link has already been used or has expired. Ask your recruiter for a new one.');
    },
    async setPassword(atsId, token, password) {
      if (typeof password !== 'string' || password.length < 10 || password.length > 200) fail(400, 'Use a password of at least 10 characters.');
      if (password.toLowerCase().includes(atsId.toLowerCase())) fail(400, 'Choose a password that does not contain your ID.');
      await this.checkLink(atsId, token);
      const salt = randomBytes(16).toString('hex');
      const hash = (await derive(password, salt, 64)).toString('hex');
      const saved = await change(kv, key(atsId), blank, (a) => {
        // Checked again inside the write, so two uses of one link cannot both win.
        if (!a.setup || !same(sha(token), a.setup.hash)) fail(410, 'This link has already been used. Ask your recruiter for a new one.');
        const { setup, wrong, ...rest } = a;
        return { ...rest, salt, hash, epoch: (a.epoch || 1) + 1, set_at: new Date(now()).toISOString() };
      });
      return saved.epoch;
    },
    async signIn(atsId, password) {
      const account = await read(kv, key(atsId), null);
      const blocked = account?.wrong && account.wrong.until > now() && account.wrong.count >= MAX_WRONG;
      const stored = account?.hash ? account : DECOY;
      const match = same((await derive(String(password), stored.salt, 64)).toString('hex'), stored.hash);
      if (blocked) fail(429, 'Too many attempts. Please wait ten minutes and try again.');
      if (!account?.hash || !match) {
        if (account) await change(kv, key(atsId), blank, (a) => ({
          ...a, wrong: a.wrong?.until > now() ? { ...a.wrong, count: a.wrong.count + 1 } : { count: 1, until: now() + WINDOW },
        }));
        fail(401, 'That ID and password do not match.');
      }
      if (account.wrong) await change(kv, key(atsId), blank, ({ wrong, ...a }) => a);
      return account.epoch;
    },
    /** Ends every session, the password and any unused link. */
    revoke: (atsId) => change(kv, key(atsId), blank, (a) => ({ epoch: (a.epoch || 1) + 1 })),
  };
}

/** Gmail ignores dots and capitals, so a.b@gmail.com and ab@gmail.com are one mailbox. */
export function mailbox(value) {
  const email = String(value || '').trim().toLowerCase();
  const [name, domain] = email.split('@');
  return ['gmail.com', 'googlemail.com'].includes(domain) ? `${name.split('+')[0].replaceAll('.', '')}@gmail.com` : email;
}
export function createAdmins({ kv, owners, now = Date.now }) {
  const fixed = new Set(owners.map(mailbox));
  const load = () => read(kv, 'admins', {});
  return {
    async allowed(email) { const m = mailbox(email); return fixed.has(m) || Boolean((await load())[m]); },
    async list() {
      return [...owners.map((email) => ({ email, owner: true })),
        ...Object.entries(await load()).filter(([m]) => !fixed.has(m)).map(([, a]) => ({ email: a.email, by: a.by, at: a.at }))];
    },
    add: (email, by) => change(kv, 'admins', {}, (all) => ({ ...all, [mailbox(email)]: { email, by, at: new Date(now()).toISOString() } })),
    async remove(email) {
      if (fixed.has(mailbox(email))) fail(400, 'This address is set in ADMIN_EMAILS. Remove it there and redeploy.');
      return change(kv, 'admins', {}, (all) => { delete all[mailbox(email)]; return all; });
    },
  };
}
