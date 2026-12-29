import { ATS_ID, cleanEmail, mergeExport, parseExport } from './ats.mjs';
import { createAccounts, createAdmins } from './accounts.mjs';
import { change, read } from './kv.mjs';
import { fail } from './errors.mjs';
import { buildJourney, forCandidate, listRow, matchPeople } from './journey.mjs';

const KEY = /^[A-Za-z0-9_-]{1,160}$/;
const PAGE = 50;

export function createApp({ config, kv, feeds, google, sessions, now = Date.now }) {
  const accounts = createAccounts({ kv, now });
  const admins = createAdmins({ kv, owners: config.owners, now });
  const urls = { ecod: config.ecodUrl, lms: config.lmsUrl };
  const stamp = () => new Date(now()).toISOString();
  const directory = () => read(kv, 'people', { rows: {}, imported_at: null, imported_by: '' });
  const log = (who, text) => change(kv, 'log', [], (rows) => [{ at: stamp(), who, text }, ...rows].slice(0, 300));
  const everyone = async () => {
    const [dir, links, list] = await Promise.all([directory(), read(kv, 'links', {}), feeds.ecodList()]);
    return { people: matchPeople(dir.rows, list.data?.people || [], links), state: list.state };
  };
  const signedOut = () => fail(401, 'Please sign in to continue.');
  const journeyOf = async (person, user = null) => {
    const id = person.ecod?.id;
    const none = { state: 'ok', data: null };
    const [ecod, lms] = id ? await Promise.all([feeds.ecodPerson(id), feeds.lmsPerson(id)]) : [none, none];
    // The list behind `person` is cached for seconds; this answer is live.
    if (user?.ecod && ecod.state === 'ok' && !ecod.data?.person.has_account) signedOut();
    return buildJourney({ person, ecod, lms, urls, now: now() });
  };

  /** Rebuilds who is asking on every request, so removed access ends at once. */
  async function identify(cookie) {
    const s = sessions.read('session', cookie);
    if (!s) return null;
    if (s.kind === 'admin') return (s.dev ? config.devAdmin : await admins.allowed(s.email)) ? { kind: 'admin', email: s.email, name: s.name } : null;
    if (s.kind !== 'candidate') return null;
    if (s.ats) {
      const [dir, account] = await Promise.all([directory(), accounts.get(s.ats)]);
      const row = dir.rows[s.ats.toLowerCase()];
      return row && account?.epoch === s.epoch ? { kind: 'candidate', ats: s.ats, name: row.name } : null;
    }
    return { kind: 'candidate', ecod: s.ecod, name: s.name };
  }
  async function ownPerson(user) {
    const { people, state } = await everyone();
    const person = people.find((p) => (user.ats ? p.ats?.id === user.ats : p.ecod?.id === user.ecod));
    if (user.ecod) {
      if (state !== 'ok') fail(503, 'ECOD is not answering right now. Your results are safe; please try again shortly.');
      if (!person?.ecod?.has_account) signedOut();
    }
    return person || signedOut();
  }
  const findPerson = async (key) => (KEY.test(key) && (await everyone()).people.find((p) => p.key.toLowerCase() === key.toLowerCase())) || fail(404, 'This person is not in the ATS import or in ECOD.');
  const atsPerson = async (key) => { const p = await findPerson(key); return p.ats ? p : fail(409, 'This person signs in with their ECOD account.'); };

  const routes = [
    ['GET', '/session', null, async ({ user }) => ({ user, sign_in: { google: Boolean(google), dev: config.devAdmin, ecod: Boolean(config.ecodUrl) } })],
    ['POST', '/login', null, async ({ body }) => {
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      if (!id || id.length > 200 || typeof body.password !== 'string' || !body.password || body.password.length > 200) fail(400, 'Enter your ID and password.');
      if (body.otp !== undefined && (typeof body.otp !== 'string' || body.otp.length > 100)) fail(400, 'Enter the code from your authenticator app.');
      const row = ATS_ID.test(id) ? (await directory()).rows[id.toLowerCase()] : null;
      // An ID in the ATS uses the password set here; everything else belongs to ECOD.
      if (row) {
        const epoch = await accounts.signIn(row.id, body.password);
        return { ok: true, _cookies: [sessions.issue('session', { kind: 'candidate', ats: row.id, epoch })] };
      }
      const user = await feeds.ecodSignIn({ username: id, password: body.password, otp: body.otp });
      if (user?.role !== 'candidate' || !user.candidate_id) fail(403, 'This form is for candidates. Team members sign in with Google.');
      return { ok: true, _cookies: [sessions.issue('session', { kind: 'candidate', ecod: user.candidate_id, name: user.name })] };
    }],
    ['POST', '/password/open', null, async ({ body }) => {
      const row = ATS_ID.test(String(body.id)) && (await directory()).rows[String(body.id).toLowerCase()];
      if (!row) fail(410, 'This link has already been used or has expired. Ask your recruiter for a new one.');
      await accounts.checkLink(row.id, body.token);
      return { id: row.id, name: row.name };
    }],
    ['POST', '/password', null, async ({ body }) => {
      const row = ATS_ID.test(String(body.id)) && (await directory()).rows[String(body.id).toLowerCase()];
      if (!row) fail(410, 'This link has already been used or has expired. Ask your recruiter for a new one.');
      const epoch = await accounts.setPassword(row.id, body.token, body.password);
      return { ok: true, _cookies: [sessions.issue('session', { kind: 'candidate', ats: row.id, epoch })] };
    }],
    ['POST', '/logout', null, async () => ({ ok: true, _cookies: [sessions.clear('session')] })],
    ['GET', '/google/start', null, async ({ query }) => {
      if (!google) fail(404, 'Google sign-in is not set up yet.');
      const { url, flow } = google.begin();
      return { _redirect: url, _cookies: [sessions.issue('google', { ...flow, to: KEY.test(query.to || '') ? query.to : '' }, 600)] };
    }],
    ['GET', '/google/callback', null, async ({ query, cookie }) => {
      const flow = sessions.read('google', cookie), done = sessions.clear('google');
      try {
        if (!google) fail(404, 'Google sign-in is not set up yet.');
        const who = await google.finish(flow, query);
        if (!await admins.allowed(who.email)) fail(403, `${who.email} is not on the admin list.`);
        return { _redirect: flow.to ? `/#p-${flow.to}` : '/', _cookies: [done, sessions.issue('session', { kind: 'admin', email: who.email, name: who.name })] };
      } catch (err) {
        if (!err.status) throw err;
        return { _redirect: `/#${err.status === 403 ? 'not-allowed' : 'google-failed'}`, _cookies: [done] };
      }
    }],
    ['POST', '/dev-admin', null, async () => {
      if (!config.devAdmin) fail(404, 'This page or action was not found.');
      return { ok: true, _cookies: [sessions.issue('session', { kind: 'admin', dev: true, email: 'local-admin', name: 'Local admin' })] };
    }],

    ['GET', '/journey', 'candidate', async ({ user }) => ({ journey: forCandidate(await journeyOf(await ownPerson(user), user)) })],

    ['GET', '/admin/people', 'admin', async ({ query }) => {
      const [{ people, state }, lms, dir] = await Promise.all([everyone(), feeds.lmsList(), directory()]);
      const rows = people.map((p) => listRow(p, lms.data?.people || {}, now()));
      const views = {
        results: (r) => r.tests > 0 || r.learning !== null, attention: (r) => r.flags.some((f) => f !== 'ready'),
        ready: (r) => r.flags.includes('ready'), training: (r) => r.stage === 'Training', all: () => true,
      };
      const counts = Object.fromEntries(Object.entries(views).map(([k, f]) => [k, rows.filter(f).length]));
      const view = Object.hasOwn(views, query.view || '') ? query.view : 'results';
      const q = String(query.q || '').trim().toLowerCase().slice(0, 100);
      // A search looks at everyone: finding a person should not depend on the open tab.
      const found = rows.filter((r) => (q ? `${r.name} ${r.key} ${r.email} ${r.company} ${r.role}`.toLowerCase().includes(q) : views[view](r)));
      const sorts = { recent: (a, b) => String(b.last_activity_at || '').localeCompare(String(a.last_activity_at || '')) || a.name.localeCompare(b.name),
        score: (a, b) => (b.score ?? -1) - (a.score ?? -1), change: (a, b) => (b.change ?? -999) - (a.change ?? -999), name: (a, b) => a.name.localeCompare(b.name) };
      found.sort(Object.hasOwn(sorts, query.sort || '') ? sorts[query.sort] : sorts.recent);
      // Everyone with a score, for the picture above the list. It ignores the open tab and search.
      const board = rows.filter((r) => r.score !== null).sort((x, y) => y.score - x.score).slice(0, 400).map(({ key, name, score, band, band_key }) => ({ key, name, score, band, band_key }));
      const page = Math.max(0, Math.min(1000, Number.parseInt(query.page, 10) || 0));
      return { rows: found.slice(page * PAGE, (page + 1) * PAGE), total: found.length, page, page_size: PAGE, counts, view, board,
        sources: { ecod: state, lms: lms.state }, imported_at: dir.imported_at };
    }],
    ['GET', '/admin/people/:key', 'admin', async ({ params }) => {
      const person = await findPerson(params.key);
      const [journey, account] = await Promise.all([journeyOf(person), person.ats ? accounts.get(person.ats.id) : null]);
      journey.admin.access = person.ats && { password_set_at: account?.set_at || null, link_expires_at: account?.setup?.expires > now() ? new Date(account.setup.expires).toISOString() : null };
      return { journey };
    }],
    ['GET', '/admin/ecod', 'admin', async ({ query }) => {
      const q = String(query.q || '').trim().toLowerCase().slice(0, 100);
      const { people } = await everyone();
      return { people: people.filter((p) => !p.ats && q && `${p.ecod.name} ${p.ecod.email}`.toLowerCase().includes(q)).slice(0, 8).map((p) => ({ id: p.ecod.id, name: p.ecod.name, email: p.ecod.email })) };
    }],
    ['POST', '/admin/people/:key/link', 'admin', async ({ user, params, body }) => {
      const { ats } = await atsPerson(params.key);
      const { people, state } = await everyone();
      if (state !== 'ok') fail(503, 'ECOD is not answering right now, so records cannot be linked.');
      if (body.ecod_id) {
        const target = people.find((p) => p.ecod?.id === body.ecod_id);
        if (!target) fail(404, 'That ECOD record was not found.');
        if (target.ats && target.ats.id !== ats.id) fail(409, `That ECOD record already belongs to ${target.ats.name} (${target.ats.id}).`);
      }
      await change(kv, 'links', {}, (all) => ({ ...all, [ats.id.toLowerCase()]: body.ecod_id || '' }));
      await log(user.email, body.ecod_id ? `Linked ${ats.id} to an ECOD record` : `Removed the ECOD link of ${ats.id}`);
      return { ok: true };
    }],
    ['POST', '/admin/people/:key/sign-in-link', 'admin', async ({ user, params }) => {
      const { ats } = await atsPerson(params.key);
      const { token, expires_at } = await accounts.createLink(ats.id, user.email);
      await log(user.email, `Created a sign-in link for ${ats.id}`);
      return { url: `${config.origin}/#set-${ats.id}-${token}`, expires_at };
    }],
    ['POST', '/admin/people/:key/revoke', 'admin', async ({ user, params }) => {
      const { ats } = await atsPerson(params.key);
      await accounts.revoke(ats.id);
      await log(user.email, `Removed the sign-in of ${ats.id}`);
      return { ok: true };
    }],
    ['GET', '/admin/settings', 'admin', async () => {
      const [dir, list, ecod, lms, history] = await Promise.all([directory(), admins.list(), feeds.ecodList(), feeds.lmsList(), read(kv, 'log', [])]);
      return { admins: list, ats: { count: Object.keys(dir.rows).length, imported_at: dir.imported_at, imported_by: dir.imported_by },
        sources: { ecod: { state: ecod.state, count: ecod.data?.people.length ?? 0 }, lms: { state: lms.state, count: Object.keys(lms.data?.people || {}).length } }, log: history.slice(0, 20) };
    }],
    ['POST', '/admin/admins', 'admin', async ({ user, body }) => {
      const email = cleanEmail(body.email) || fail(400, 'Enter a full Gmail address.');
      if (body.remove) await admins.remove(email); else await admins.add(email, user.email);
      await log(user.email, `${body.remove ? 'Removed' : 'Added'} admin ${email}`);
      return { admins: await admins.list() };
    }],
    ['POST', '/admin/import', 'admin', async ({ user, body }) => {
      const { rows, problems } = parseExport(body.file);
      const at = stamp();
      const preview = mergeExport((await directory()).rows, rows, at).count;
      const result = { total: Object.keys(rows).length, ...preview, problems: problems.slice(0, 20), problem_count: problems.length };
      if (!result.total) fail(400, problems[0] || 'No candidates were found in this file.');
      if (body.commit !== true) return { ...result, saved: false };
      await change(kv, 'people', { rows: {} }, (old) => ({ rows: mergeExport(old.rows, rows, at, body.remove_missing === true).next, imported_at: at, imported_by: user.email }));
      await log(user.email, `Saved ${result.total} ${result.total === 1 ? 'person' : 'people'} from the ATS${body.remove_missing === true && preview.missing ? ` and removed ${preview.missing}` : ''}`);
      return { ...result, saved: true };
    }],
  ].map(([method, pattern, role, handler]) => ({ method, role, handler, regex: new RegExp(`^${pattern.replace(':key', '(?<key>[^/]+)')}$`) }));

  return async function app({ method, path, query = {}, cookie = '', body = {} }) {
    const headers = (result) => (result?._cookies ? { 'set-cookie': result._cookies } : {});
    try {
      if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Send a JSON object.');
      const route = routes.find((r) => r.method === method && r.regex.test(path)) || fail(404, 'This page or action was not found.');
      const user = await identify(cookie);
      if (route.role && !user) signedOut();
      if (route.role && user.kind !== route.role) fail(403, 'This page is not available to your account.');
      const result = await route.handler({ user, query, body, cookie, params: { ...path.match(route.regex).groups } });
      if (result._redirect) return { status: 302, body: null, headers: { ...headers(result), location: result._redirect } };
      const { _cookies, ...data } = result;
      return { status: 200, body: data, headers: headers(result) };
    } catch (err) {
      if (!err.status) console.error('[journey]', method, path.split('/').slice(0, 3).join('/'), err.name, err.message);
      return { status: err.status || 500, headers: err.status === 401 && path !== '/login' ? { 'set-cookie': [sessions.clear('session')] } : {},
        body: { error: err.status ? err.message : 'Something went wrong here. Please try again.', ...(err.code && err.status ? { code: err.code } : {}) } };
    }
  };
}
