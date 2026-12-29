import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ats, world } from './world.mjs';

const setLink = (url) => { const [, id, token] = /#set-([A-Za-z0-9]+)-(.+)$/.exec(url); return { id, token }; };

test('candidates: an ECOD sign-in opens only their own journey, without anything meant for staff', async (t) => {
  const w = world(t);
  await w.load([ats('Anthro1', 'Rohit Verma', { email: 'Rohit@Example.test' })]);
  const c = w.browser();
  assert.equal((await c.get('/journey')).status, 401);
  assert.equal((await c.post('/login', { id: 'rohit', password: 'wrong' })).status, 401);
  assert.equal((await c.post('/login', { id: 'rohit', password: 'ecod-password' })).status, 200);
  const { body } = await c.get('/journey');
  assert.equal(body.journey.name, 'Rohit Verma');
  assert.equal(body.journey.tests.length, 2);
  assert.equal(body.journey.path.steps[body.journey.path.index], 'Training');
  const text = JSON.stringify(body);
  assert.doesNotMatch(text, /SECRET|integrity|profile_score|"admin"|Sourced|linkedin|suggestion":\{"id/i);
  for (const path of ['/admin/people', '/admin/people/ecod-c-only', '/admin/settings', '/admin/ecod?q=o']) assert.equal((await c.get(path)).status, 403, path);
  for (const path of ['/admin/import', '/admin/admins', '/admin/people/Anthro1/link', '/admin/people/Anthro1/sign-in-link']) assert.equal((await c.post(path, {})).status, 403, path);
  assert.ok(w.state.calls.some((x) => x.url.endsWith('/auth/logout')), 'the ECOD session used for the check is ended');
  w.state.ecodPeople[0].has_account = false;
  assert.equal((await c.get('/journey')).status, 401, 'a deactivated ECOD account loses access at once');
});

test('candidates: an ECOD staff account cannot use the candidate form', async (t) => {
  const w = world(t);
  const r = await w.browser().post('/login', { id: 'boss', password: 'ecod-password' });
  assert.equal(r.status, 403);
  assert.equal(r.headers['set-cookie'], undefined);
});

test('ATS ID sign-in: one-time link, password, second use refused, new link and removal end old sessions', async (t) => {
  const w = world(t);
  const admin = await w.load([ats('Anthro7', 'Asha Rao', { stage: 'Rejected' }), ats('Anthro8', 'Other Person')]);
  const c = w.browser();
  assert.equal((await c.post('/login', { id: 'Anthro7', password: 'anything-at-all' })).status, 401, 'no password set yet');
  const made = (await admin.post('/admin/people/Anthro7/sign-in-link')).body;
  assert.match(made.url, /^https:\/\/journey\.test\/#set-Anthro7-/);
  const link = setLink(made.url);
  assert.doesNotMatch(JSON.stringify(await w.kv.get('acct/anthro7')), new RegExp(link.token), 'only a hash is stored');
  assert.equal((await c.post('/password/open', link)).body.name, 'Asha Rao');
  assert.equal((await c.post('/password/open', { ...link, id: 'Anthro8' })).status, 410, 'a link works for its own person only');
  assert.equal((await c.post('/password', { ...link, password: 'short' })).status, 400);
  assert.equal((await c.post('/password', { ...link, password: 'my-anthro7-password' })).status, 400);
  const both = await Promise.all([w.browser().post('/password', { ...link, password: 'a long password 1' }), w.browser().post('/password', { ...link, password: 'a long password 2' })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 410], 'one link sets one password');
  const password = both[0].status === 200 ? 'a long password 1' : 'a long password 2';
  assert.equal((await c.post('/login', { id: 'anthro7', password })).status, 200);
  const own = (await c.get('/journey')).body.journey;
  assert.equal(own.name, 'Asha Rao');
  assert.equal(own.path.side, 'Closed');
  await admin.post('/admin/people/Anthro7/revoke');
  assert.equal((await c.get('/journey')).status, 401);
  assert.equal((await c.post('/login', { id: 'Anthro7', password })).status, 401);
});

test('ATS ID sign-in: links expire and repeated wrong passwords pause the account', async (t) => {
  const w = world(t);
  const admin = await w.load([ats('Anthro7', 'Asha Rao')]);
  const old = setLink((await admin.post('/admin/people/Anthro7/sign-in-link')).body.url);
  w.advance(8 * 864e5);
  assert.equal((await w.browser().post('/password/open', old)).status, 410);
  const admin2 = await w.admin();
  const link = setLink((await admin2.post('/admin/people/Anthro7/sign-in-link')).body.url);
  await w.browser().post('/password', { ...link, password: 'a long password' });
  for (let i = 0; i < 20; i += 1) assert.equal((await w.browser().post('/login', { id: 'Anthro7', password: 'nope' })).status, 401);
  assert.equal((await w.browser().post('/login', { id: 'Anthro7', password: 'a long password' })).status, 429);
  w.advance(11 * 60_000);
  assert.equal((await w.browser().post('/login', { id: 'Anthro7', password: 'a long password' })).status, 200);
});

test('admins: Google with an allowed Gmail; others refused; removal works on the next request', async (t) => {
  const w = world(t);
  const a = await w.google('Owner@gmail.com', 'Anthro0000');
  assert.equal(a.back.headers.location, '/#p-Anthro0000', 'the ATS link still opens the person after sign-in');
  assert.equal(a.sent.get('code_challenge_method'), 'S256');
  assert.equal((await a.get('/admin/people')).status, 200);
  assert.equal((await a.get('/journey')).status, 403);
  const stranger = await w.google('stranger@gmail.com');
  assert.equal(stranger.back.headers.location, '/#not-allowed');
  assert.equal((await stranger.get('/admin/people')).status, 401);
  assert.equal((await a.post('/admin/admins', { email: 'new.person@gmail.com' })).status, 200);
  const added = await w.google('newperson@gmail.com');
  assert.equal((await added.get('/admin/people')).status, 200, 'Gmail ignores dots');
  await a.post('/admin/admins', { email: 'new.person@gmail.com', remove: true });
  assert.equal((await added.get('/admin/people')).status, 401);
  assert.equal((await a.post('/admin/admins', { email: 'owner@gmail.com', remove: true })).status, 400, 'the first admin cannot be locked out');
});

test('Google: a wrong state, audience, nonce or unverified email never signs anyone in', async (t) => {
  for (const claims of [{ aud: 'other' }, { nonce: 'other' }, { email_verified: false }, { iss: 'https://evil.test' }, { exp: 1 }]) {
    const r = await world(t, { googleClaims: claims }).google('owner@gmail.com');
    assert.notEqual(r.back.headers.location, '/', JSON.stringify(claims));
    assert.equal((await r.get('/admin/people')).status, 401);
  }
  const w = world(t), b = w.browser();
  await b.get('/google/start');
  assert.equal((await b.get('/google/callback?code=abc&state=forged')).headers.location, '/#google-failed');
  assert.equal(new URL((await b.get('/google/start?to=//evil.test')).headers.location).hostname, 'accounts.google.com');
});

test('the local admin button exists only when it is switched on', async (t) => {
  assert.equal((await world(t).browser().post('/dev-admin')).status, 404);
  const b = world(t, { dev: true }).browser();
  await b.post('/dev-admin');
  assert.equal((await b.get('/admin/people')).status, 200);
});
