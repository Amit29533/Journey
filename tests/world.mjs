import { createApp } from '../src/app.mjs';
import { memoryKv } from '../src/kv.mjs';
import { createSessions } from '../src/session.mjs';
import { createFeeds } from '../src/feeds.mjs';
import { createGoogle } from '../src/google.mjs';

export const NOW = Date.parse('2026-12-20T12:00:00Z');
const ago = (days) => new Date(NOW - days * 864e5).toISOString();
const comp = (id, name, score_pct, level, target) => ({ competency_id: id, name, weight: 50, score_pct, observed_level: level, target_level: target,
  gap: target - level, status: target - level >= 2 ? 'critical_gap' : target - level === 1 ? 'moderate_gap' : 'met' });
const paper = (id, days, overall, key, label, competencies) => ({
  id, role_id: 'rsa', role_name: 'Databricks RSA', status: 'scored', created_at: ago(days + 2), submitted_at: ago(days), scored_at: ago(days - 1),
  overall_pct: overall, readiness_key: key, readiness_label: label, question_count: 50, level_thresholds: [0, 20, 40, 60, 80],
  bands: [{ key: 'enterprise_ready', label: 'Enterprise Ready', min: 80 }, { key: 'not_ready', label: 'Not Yet Ready', min: 0 }],
  report: { competencies, areas_to_improve: competencies.filter((c) => c.gap > 0).map((c) => ({ competency_id: c.competency_id, recommended_focus: `Practise ${c.name}` })) },
  staff: { integrity: { level: 'review', reasons: ['SECRET 4 tab switches'] } },
});
export const rohitTests = [
  paper('t1', 60, 48, 'not_ready', 'Not Yet Ready', [comp('gov', 'Governance', 30, 2, 4), comp('perf', 'Performance', 62, 4, 4)]),
  paper('t2', 10, 66.5, 'development_needed', 'Development Needed', [comp('gov', 'Governance', 65, 4, 4), comp('perf', 'Performance', 45, 3, 4)]),
];
const lesson = (id, days, first, best) => ({ id, title: `Lesson ${id}`, completed_at: days === null ? '' : ago(days), attempts: 1, first_percent: first, best_percent: best });
export const ats = (id, name, extra = {}) => ({ id, name, email: '', stage: 'Training', company: 'SECRET Corp', profile_score: 97, ...extra });

export function world(t, { admins = ['owner@gmail.com'], dev = false, googleClaims } = {}) {
  let now = NOW;
  const ecodPeople = [
    { id: 'c-rohit', name: 'Rohit Verma', email: 'rohit@example.test', has_account: true, stage: 'enrichment', target_role: 'Databricks RSA' },
    { id: 'c-meera', name: 'Meera Shah', email: 'meera.work@example.test', has_account: true, stage: 'intake', target_role: 'Databricks RSA' },
    { id: 'c-only', name: 'Only Ecod', email: 'only@example.test', has_account: true, stage: 'assessment', target_role: 'SAMA' },
  ];
  const state = { ecodDown: false, lmsDown: false, calls: [], ecodPeople };
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const slim = ({ report, staff, bands, level_thresholds, ...rest }) => rest;
  const fetcher = async (target, options = {}) => {
    const url = new URL(target); state.calls.push({ url: url.href, options });
    if (url.hostname === 'oauth2.googleapis.com') {
      const claims = { iss: 'https://accounts.google.com', aud: 'gid', exp: NOW / 1000 + 9e8, email_verified: true, nonce: state.nonce, ...googleClaims };
      return json(200, { id_token: `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y` });
    }
    if (url.hostname === 'ecod.test') {
      if (state.ecodDown) throw new Error('offline');
      if (url.pathname === '/api/auth/login') {
        const b = JSON.parse(options.body);
        if (b.password !== 'ecod-password') return json(401, { error: 'Invalid username or password.' });
        if (b.username === 'boss') return json(200, { token: 'a'.repeat(64), user: { role: 'admin', name: 'Boss' } });
        return json(200, { token: 'b'.repeat(64), user: { role: 'candidate', candidate_id: `c-${b.username.split('@')[0]}`, name: b.username } });
      }
      if (url.pathname === '/api/auth/logout') return json(200, { ok: true });
      if (options.headers['x-journey-key'] !== 'k'.repeat(40)) return json(401, {});
      const people = ecodPeople.map((p) => ({ ...p, tests: p.id === 'c-rohit' ? rohitTests.map(slim) : [] }));
      if (url.pathname.endsWith('/people')) return json(200, { people });
      const person = people.find((p) => url.pathname.endsWith(`/${p.id}`));
      return person ? json(200, { person, tests: p2(person) }) : json(404, {});
    }
    if (state.lmsDown) return json(500, {});
    const course = { id: 'co1', title: 'Governance in practice', competency_ids: ['gov'], duration_minutes: 90 };
    if (url.pathname === '/api/integration/journey') return json(200, { people: { 'c-rohit': [{ course_id: 'co1', title: course.title, competency_ids: ['gov'], completed: 3, total: 4, percent: 75, completed_at: null, started_at: ago(50), last_activity_at: ago(20) }] } });
    const mine = url.pathname.endsWith('/c-rohit');
    return json(200, { access: mine ? 'active' : 'not_invited', catalogue: [course, { id: 'co2', title: 'Performance and cost', competency_ids: ['perf'] }],
      enrollments: mine ? [{ course, started_at: ago(50), completed_at: null, last_activity_at: ago(20), retest: null, training: { completed: 3, total: 4, percent: 75, next_lesson_title: 'Lesson d', modules: [{ title: 'M', completed: 3, total: 4, percent: 75 }],
        lessons: [lesson('a', 40, 33, 100), lesson('b', 30, 67, 100), lesson('c', 20, 33, 67), lesson('d', null, null, null)] } }] : [] });
  };
  const p2 = (person) => (person.id === 'c-rohit' ? rohitTests : []);
  const config = { origin: 'https://journey.test', secure: true, ecodUrl: 'https://ecod.test', lmsUrl: 'https://lms.test', serviceKey: 'k'.repeat(40), owners: admins, devAdmin: dev, google: { id: 'gid', secret: 'gs' } };
  const kv = memoryKv();
  const sessions = createSessions({ key: '1'.repeat(64), secure: true });
  const clock = () => now;
  const app = createApp({ config, kv, sessions, now: clock, feeds: createFeeds({ ...config, fetcher, now: clock }), google: createGoogle({ ...config, fetcher }) });
  /** A browser: keeps its cookies between calls. */
  const browser = () => {
    const jar = new Map();
    const call = async (method, path, body) => {
      const [p, q = ''] = path.split('?');
      const r = await app({ method, path: p, query: Object.fromEntries(new URLSearchParams(q)), body, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') });
      for (const c of r.headers['set-cookie'] || []) { const [pair] = c.split(';'); const i = pair.indexOf('='); if (/Max-Age=0/.test(c)) jar.delete(pair.slice(0, i)); else jar.set(pair.slice(0, i), pair.slice(i + 1)); }
      return r;
    };
    return { jar, get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b) };
  };
  const google = async (email, to = '') => {
    const b = browser();
    const start = await b.get(`/google/start${to ? `?to=${to}` : ''}`);
    const sent = new URL(start.headers.location).searchParams;
    state.nonce = sent.get('nonce'); googleClaims = { email, ...googleClaims, ...(googleClaims?.email ? {} : { email }) };
    const back = await b.get(`/google/callback?code=abc&state=${sent.get('state')}`);
    googleClaims = undefined;
    return Object.assign(b, { back, sent });
  };
  const admin = () => google('owner@gmail.com');
  const load = async (rows) => { const a = await admin(); const r = await a.post('/admin/import', { file: JSON.stringify({ candidates: rows }), commit: true, remove_missing: true }); if (r.status !== 200) throw new Error(JSON.stringify(r.body)); return a; };
  return { app, kv, state, browser, google, admin, load, sessions, advance: (ms) => { now += ms; } };
}
