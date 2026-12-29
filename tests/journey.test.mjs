import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ats, world } from './world.mjs';
import { mergeExport, parseExport } from '../src/ats.mjs';
import { matchPeople } from '../src/journey.mjs';
import { readConfig } from '../src/config.mjs';
import { blobKv, change, fileKv, memoryKv } from '../src/kv.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('journey: score change, closed and open gaps, stall and retries come from the recorded facts', async (t) => {
  const w = world(t);
  const a = await w.load([ats('Anthro1', 'Rohit Verma', { email: 'rohit@example.test', stage: 'Interview' })]);
  const { journey } = (await a.get('/admin/people/anthro1')).body;
  const [track] = journey.tracks;
  assert.equal(track.change, 18.5);
  const skill = (name) => track.skills.find((s) => s.name === name);
  assert.equal(skill('Governance').first_pct, 30);
  assert.equal(skill('Governance').state, 'met');
  assert.equal(skill('Performance').state, 'suggested');
  assert.equal(skill('Performance').suggestion.title, 'Performance and cost');
  assert.equal(skill('Performance').target_pct, 60);
  const has = (key) => journey.insights.find((i) => i.key === key);
  assert.match(has('score_up').title, /18\.5 points/);
  assert.equal(has('gaps_closed').evidence, 'Governance');
  assert.match(has('stalled').title, /20 days/);
  assert.match(has('retries').evidence, /First try averages 44%, best 89%/);
  assert.equal(has('integrity').admin, true);
  assert.equal(has('retest'), undefined, 'the course is not finished');
  assert.equal(journey.next.title, 'Next lesson: Lesson d');
  assert.equal(journey.weeks.reduce((n, x) => n + x.lessons, 0), 3);
});

test('journey: one system down leaves the rest readable and says which part is missing', async (t) => {
  const w = world(t);
  const a = await w.load([ats('Anthro1', 'Rohit Verma', { email: 'rohit@example.test' })]);
  w.state.lmsDown = true;
  const { journey } = (await a.get('/admin/people/Anthro1')).body;
  assert.deepEqual(journey.sources, { ecod: 'ok', lms: 'down' });
  assert.equal(journey.tests.length, 2);
  w.state.ecodDown = true;
  w.advance(31_000);
  const list = (await a.get('/admin/people?view=all')).body;
  assert.equal(list.sources.ecod, 'down');
  assert.equal(list.rows[0].name, 'Rohit Verma');
});

test('matching: unique emails join, shared emails and names never do, and an admin link wins', async (t) => {
  const ecod = [{ id: 'e1', name: 'Asha Rao', email: 'asha@x.test' }, { id: 'e2', name: 'Ravi K', email: 'dup@x.test' }, { id: 'e3', name: 'Ravi K', email: 'dup@x.test' }, { id: 'e4', name: 'Neha  Jain', email: 'n@x.test' }];
  const rows = { a1: { id: 'A1', name: 'Asha R', email: 'asha@x.test' }, a2: { id: 'A2', name: 'Ravi K', email: 'dup@x.test' }, a3: { id: 'A3', name: 'neha jain', email: '' } };
  const by = (people, key) => people.find((p) => p.key === key);
  const auto = matchPeople(rows, ecod, {});
  assert.equal(by(auto, 'A1').ecod.id, 'e1');
  assert.equal(by(auto, 'A2').ecod, null);
  assert.equal(by(auto, 'A2').suggestion, null);
  assert.equal(by(auto, 'A3').ecod, null, 'a name alone never joins two records');
  assert.equal(by(auto, 'A3').suggestion.id, 'e4');
  const linked = matchPeople(rows, ecod, { a3: 'e1' });
  assert.equal(by(linked, 'A3').ecod.id, 'e1');
  assert.equal(by(linked, 'A1').ecod, null, 'one ECOD record belongs to one person');
  const w = world(t);
  const a = await w.load([ats('Anthro1', 'Rohit Verma', { email: 'rohit@example.test' }), ats('Anthro2', 'Meera Shah')]);
  assert.equal((await a.post('/admin/people/Anthro2/link', { ecod_id: 'c-rohit' })).status, 409);
  assert.equal((await a.post('/admin/people/Anthro2/link', { ecod_id: 'c-meera' })).status, 200);
  assert.equal((await a.get('/admin/people/Anthro2')).body.journey.admin.ecod.id, 'c-meera');
});

test('admin list: tabs, search across everyone, paging and flags', async (t) => {
  const w = world(t);
  const crowd = Array.from({ length: 120 }, (_, i) => ats(`Anthro${100 + i}`, `Person ${i}`, { stage: 'Sourced' }));
  const a = await w.load([ats('Anthro1', 'Rohit Verma', { email: 'rohit@example.test' }), ats('Anthro2', 'Nobody Linked'), ...crowd]);
  const results = (await a.get('/admin/people')).body;
  assert.equal(results.total, 1);
  assert.deepEqual([results.rows[0].score, results.rows[0].change, results.rows[0].learning, results.rows[0].flags], [66.5, 18.5, 75, ['stalled']]);
  assert.deepEqual(results.board.map((b) => [b.key, b.score]), [['Anthro1', 66.5]], 'only people with a score are drawn');
  assert.equal(results.counts.all, 124, 'ECOD people who are not in the ATS are listed too');
  assert.deepEqual((await a.get('/admin/people?view=attention')).body.rows.map((r) => r.key).sort(), ['Anthro1', 'Anthro2']);
  const page = (await a.get('/admin/people?view=all&page=2')).body;
  assert.equal(page.rows.length, 24);
  assert.equal((await a.get('/admin/people?q=person 77')).body.rows[0].key, 'Anthro177');
  assert.equal((await a.get('/admin/people/__proto__')).status, 404);
});

test('import: JSON and CSV, private columns dropped, problems named, short lists only add, stage changes kept', async (t) => {
  const csv = parseExport('\uFEFFID,Candidate,Email,Phone,Stage,Exp (yrs),Notes\r\nAnthro5,"Rao, Asha",ASHA@x.test,99999,training,12.3,"private, note"\r\n,No Id,,,,,\r\nAnthro5,Twice,,,,,\r\nAnthro6,Dev,bad-email,,Weird,,\r\n');
  assert.deepEqual(Object.keys(csv.rows), ['anthro5', 'anthro6']);
  assert.equal(csv.rows.anthro5.name, 'Rao, Asha');
  assert.equal(csv.rows.anthro5.stage, 'Training');
  assert.equal(csv.rows.anthro5.email, 'asha@x.test');
  assert.equal(csv.rows.anthro6.email, '');
  assert.equal(csv.problems.length, 3);
  assert.doesNotMatch(JSON.stringify(csv.rows), /99999|private/);
  const moved = mergeExport(mergeExport({}, csv.rows, 'd1').next, { anthro5: { ...csv.rows.anthro5, stage: 'Interview' } }, 'd2');
  assert.deepEqual(moved.count, { added: 0, changed: 1, same: 0, missing: 1 });
  assert.deepEqual(moved.next.anthro5.stage_history.map((s) => s.stage), ['Training', 'Interview']);
  const w = world(t);
  const a = await w.load([ats('Anthro1', 'A'), ats('Anthro2', 'B')]);
  const file = JSON.stringify([ats('Anthro1', 'A')]);
  const inAts = async () => (await a.get('/admin/people?view=all')).body.rows.filter((r) => r.in_ats).length;
  assert.deepEqual([(await a.post('/admin/import', { file })).body.saved, (await a.post('/admin/import', { file })).body.missing], [false, 1]);
  assert.equal((await a.post('/admin/import', { file, commit: true })).body.saved, true);
  assert.equal(await inAts(), 2, 'a short list removes nobody');
  await a.post('/admin/import', { file: 'ID,Name,Stage\nAnthro9,New Person,Training', commit: true });
  assert.equal(await inAts(), 3);
  await a.post('/admin/import', { file: 'ID,Name,Stage\nAnthro1,A,Offer', commit: true });
  const kept = (await a.get('/admin/people/Anthro1')).body.journey.admin.ats;
  assert.deepEqual([kept.stage, kept.company], ['Offer', 'SECRET Corp'], 'a short line keeps what it does not mention');
  await a.post('/admin/import', { file, commit: true, remove_missing: true });
  assert.equal(await inAts(), 1);
  assert.equal((await a.post('/admin/import', { file: 'hello' })).status, 400);
});

test('configuration: unsafe settings stop the site from starting', () => {
  const env = { APP_ORIGIN: 'https://j.test', JOURNEY_SESSION_KEY: 'a'.repeat(64) };
  assert.equal(readConfig({ ...env, DEV_ADMIN: '1' }).devAdmin, false, 'the local admin button never works on a real address');
  assert.throws(() => readConfig({ APP_ORIGIN: 'https://j.test' }), /JOURNEY_SESSION_KEY/);
  assert.throws(() => readConfig({ ...env, ECOD_URL: 'http://ecod.test' }), /HTTPS/);
  assert.throws(() => readConfig({ ...env, JOURNEY_SERVICE_KEY: 'short' }), /32/);
});

/** Netlify Blobs as hosted: every record has an ETag and conditional writes are honoured. */
function hostedBlobs() {
  const rows = new Map(); let n = 0;
  return { rows, async getWithMetadata(key) { const r = rows.get(key); return r ? { data: JSON.parse(r.text), etag: r.etag, metadata: {} } : null; },
    async setJSON(key, value, { onlyIfMatch, onlyIfNew } = {}) {
      const r = rows.get(key);
      if ((onlyIfNew && r) || (onlyIfMatch && r?.etag !== onlyIfMatch)) return { modified: false };
      rows.set(key, { text: JSON.stringify(value), etag: `"${n += 1}"` }); return { modified: true };
    } };
}
test('storage: simultaneous changes are all kept on every backend, and unversioned hosted storage is refused', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'journey-kv-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const kv of [memoryKv(), fileKv(dir), blobKv(hostedBlobs())]) {
    await Promise.all([1, 2, 3, 4].map((i) => change(kv, 'links', {}, (all) => ({ ...all, [i]: i }))));
    assert.deepEqual((await kv.get('links')).value, { 1: 1, 2: 2, 3: 3, 4: 4 });
    await assert.rejects(async () => kv.get('../secret'));
  }
  const noTags = { getWithMetadata: async () => ({ data: {}, etag: undefined }) };
  await assert.rejects(() => blobKv(noTags).get('links'), /version/);
});
