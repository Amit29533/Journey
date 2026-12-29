import { ATS_PATH } from './ats.mjs';
import { DAY, buildInsights, isScored, retestReady, stalledFor, testDate } from './insights.mjs';

const time = (v) => (v ? Date.parse(v) || 0 : 0);
const nameKey = (v) => String(v || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const round = (n) => Math.round(n * 10) / 10;
export const ECOD_PATH = [['intake', 'Intake'], ['role_mapped', 'Role mapping'], ['assessment', 'Assessment'], ['gap_mapping', 'Gap mapping'],
  ['enrichment', 'Enrichment'], ['validation', 'Validation'], ['enterprise_ready', 'Enterprise ready']];
// Sourcing is our side of the story, so a candidate sees one neutral first step.
const CANDIDATE_PATH = ['Profile', 'Screening', 'Training', 'Interview', 'Offer', 'Hired'];

/**
 * Joins ATS rows to ECOD records: a link made by an admin first, then an email
 * that is unique on both sides. A shared name is only ever a suggestion.
 */
export function matchPeople(atsRows, ecodPeople, links) {
  const group = (items, keyOf) => {
    const map = new Map();
    for (const item of items) { const k = keyOf(item); if (k) map.set(k, [...(map.get(k) || []), item]); }
    return map;
  };
  const rows = Object.values(atsRows);
  const ecodById = new Map(ecodPeople.map((p) => [p.id, p]));
  const taken = new Set(Object.values(links).filter((id) => id && ecodById.has(id)));
  const atsEmail = group(rows, (r) => r.email), ecodEmail = group(ecodPeople, (p) => p.email);
  const ecodName = group(ecodPeople, (p) => nameKey(p.name)), atsName = group(rows, (r) => nameKey(r.name));
  const used = new Set(), people = [];
  for (const ats of rows) {
    const key = ats.id.toLowerCase();
    const person = { key: ats.id, ats, ecod: null, link: null, suggestion: null };
    if (key in links) {
      person.ecod = ecodById.get(links[key]) || null;
      person.link = 'manual';
    } else {
      const same = ats.email ? ecodEmail.get(ats.email) || [] : [];
      if (same.length === 1 && atsEmail.get(ats.email).length === 1 && !taken.has(same[0].id)) { person.ecod = same[0]; person.link = 'email'; }
      else {
        const named = ecodName.get(nameKey(ats.name)) || [];
        if (named.length === 1 && atsName.get(nameKey(ats.name)).length === 1 && !taken.has(named[0].id)) person.suggestion = { id: named[0].id, name: named[0].name, email: named[0].email };
      }
    }
    if (person.ecod) used.add(person.ecod.id);
    people.push(person);
  }
  for (const p of people) if (p.suggestion && used.has(p.suggestion.id)) p.suggestion = null;
  for (const ecod of ecodPeople) if (!used.has(ecod.id)) people.push({ key: `ecod-${ecod.id}`, ats: null, ecod, link: null, suggestion: null });
  return people;
}

/** One line of the admin list, from the list feeds only. */
export function listRow(person, lmsPeople, now) {
  const tests = person.ecod?.tests || [];
  const courses = (person.ecod && lmsPeople[person.ecod.id]) || [];
  const scored = tests.filter(isScored).sort((a, b) => time(testDate(a)) - time(testDate(b)));
  const latest = scored.at(-1) || null;
  const track = latest ? scored.filter((t) => t.role_id === latest.role_id) : [];
  const total = courses.reduce((n, c) => n + c.total, 0), done = courses.reduce((n, c) => n + c.completed, 0);
  const activity = Math.max(0, ...tests.map((t) => time(t.scored_at || t.submitted_at || t.started_at)), ...courses.map((c) => time(c.last_activity_at)));
  const flags = [];
  if (stalledFor(courses, now) !== null) flags.push('stalled');
  if (tests.some((t) => t.status === 'submitted')) flags.push('waiting');
  if (retestReady(tests, courses)) flags.push('retest');
  if (latest?.readiness_key === 'enterprise_ready' && !['Interview', 'Offer', 'Hired', 'Rejected'].includes(person.ats?.stage)) flags.push('ready');
  if (person.ats?.stage === 'Training' && !person.ecod) flags.push('unlinked');
  return {
    key: person.key, name: person.ats?.name || person.ecod.name, email: person.ats?.email || person.ecod?.email || '',
    company: person.ats?.company || '', stage: person.ats?.stage || '', in_ats: Boolean(person.ats),
    role: latest?.role_name || person.ecod?.target_role || person.ats?.role || '',
    tests: tests.length, score: latest?.overall_pct ?? null, band_key: latest?.readiness_key || '', band: latest?.readiness_label || '',
    change: track.length > 1 ? round(latest.overall_pct - track[0].overall_pct) : null,
    learning: total ? Math.round((done / total) * 100) : null, last_activity_at: activity ? new Date(activity).toISOString() : null, flags,
  };
}

function buildTracks(tests, courses, catalogue) {
  const byRole = new Map();
  for (const t of tests) byRole.set(t.role_id, [...(byRole.get(t.role_id) || []), t]);
  return [...byRole.entries()].map(([role_id, mine]) => {
    const scored = mine.filter(isScored);
    const latest = scored.at(-1) || null;
    const skills = new Map();
    for (const t of scored) for (const c of t.report?.competencies || []) {
      const entry = skills.get(c.competency_id) || { id: c.competency_id, name: c.name, weight: c.weight, pct: null, level: null, gap: null, status: 'untested', first_pct: null, first_gap: null, tested_at: null };
      entry.target = c.target_level; entry.name = c.name;
      if (c.status !== 'untested') {
        if (entry.first_pct === null) { entry.first_pct = c.score_pct; entry.first_gap = c.gap; }
        Object.assign(entry, { pct: c.score_pct, level: c.observed_level, gap: c.gap, status: c.status, tested_at: testDate(t) });
      }
      const focus = (t.report.areas_to_improve || []).find((a) => a.competency_id === c.competency_id);
      if (focus) entry.focus = focus.recommended_focus || '';
      skills.set(c.competency_id, entry);
    }
    const thresholds = latest?.level_thresholds?.length ? latest.level_thresholds : null;
    const list = [...skills.values()].map((s) => {
      const course = courses.filter((c) => c.competency_ids.includes(s.id)).sort((a, b) => b.percent - a.percent)[0] || null;
      const offer = course ? null : catalogue.find((c) => c.competency_ids.includes(s.id) && !courses.some((mineC) => mineC.course_id === c.id)) || null;
      const state = s.status === 'untested' ? 'untested' : s.gap <= 0 ? 'met'
        : !course ? (offer ? 'suggested' : 'uncovered')
        : !course.completed_at ? 'learning' : time(course.completed_at) > time(s.tested_at) ? 'retest' : 'still_open';
      return { ...s, target_pct: thresholds?.[s.target - 1] ?? null, state,
        course: course && { title: course.title, percent: course.percent }, suggestion: offer && { title: offer.title } };
    }).sort((a, b) => (b.gap ?? -9) - (a.gap ?? -9) || b.weight - a.weight);
    return { role_id, role_name: mine.at(-1).role_name, scored, latest, first: scored[0] || null,
      change: scored.length > 1 ? round(latest.overall_pct - scored[0].overall_pct) : null, bands: latest?.bands || [], skills: list };
  }).sort((a, b) => time(testDate(b.latest || {})) - time(testDate(a.latest || {})));
}

function weekly(courses, now) {
  const done = courses.flatMap((c) => c.lessons).map((l) => time(l.completed_at)).filter(Boolean);
  if (!done.length) return [];
  const monday = (t) => { const d = new Date(t); d.setUTCHours(0, 0, 0, 0); return d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY; };
  const end = monday(now), start = Math.max(monday(Math.min(...done)), end - 51 * 7 * DAY);
  const weeks = [];
  for (let at = start; at <= end; at += 7 * DAY) weeks.push({ start: new Date(at).toISOString(), lessons: done.filter((t) => t >= at && t < at + 7 * DAY).length });
  return weeks;
}

function nextStep({ tests, courses, tracks, urls, now }) {
  const step = (title, detail, href = '', action = '') => ({ title, detail, href, action });
  const running = tests.find((t) => t.status === 'in_progress');
  if (running) return step('Finish your test', `${running.role_name} is open. Its timer keeps running while you are away.`, urls.ecod, 'Open ECOD');
  const assigned = tests.find((t) => t.status === 'assigned');
  if (assigned && time(assigned.scheduled_at) > now) return step('Your test is booked', `${assigned.role_name}. It opens at the booked time and cannot be started early.`, urls.ecod, 'Open ECOD');
  if (assigned) return step('Take your test', `${assigned.role_name}${assigned.question_count ? `, ${assigned.question_count} questions` : ''}. Check your microphone first.`, urls.ecod, 'Open ECOD');
  const open = courses.filter((c) => c.completed < c.total).sort((a, b) => time(b.last_activity_at) - time(a.last_activity_at))[0];
  if (open) return step(open.next_lesson ? `Next lesson: ${open.next_lesson}` : 'Continue your course', `${open.title}, ${open.completed} of ${open.total} lessons done.`, urls.lms, 'Continue learning');
  if (tests.some((t) => t.status === 'submitted')) return step('Your test is being scored', 'Nothing to do for now. The result appears here as soon as it is ready.');
  if (retestReady(tests, courses)) return courses.some((c) => c.retest)
    ? step('Your retest request is in', 'Your administrator will allocate the test.')
    : step('Ask for a retest', 'You have finished your courses. Request a reassessment from your course page.', urls.lms, 'Open the LMS');
  const offer = tracks[0]?.skills.find((s) => s.suggestion);
  if (offer) return step(`Course for your gap: ${offer.suggestion.title}`, `It covers ${offer.name}. Ask your administrator to assign it.`, urls.lms, 'Open the LMS');
  return step('Nothing to do right now', tests.length ? 'You are up to date.' : 'Tests and courses appear here once they are assigned.');
}

/** The full journey as an admin sees it. Use forCandidate() before it goes to a candidate. */
export function buildJourney({ person, ecod, lms, urls, now }) {
  const detail = ecod.data, ats = person.ats;
  const tests = (detail?.tests || []).map(({ staff, ...t }) => ({ ...t, integrity: staff?.integrity || null }))
    .sort((a, b) => time(testDate(a)) - time(testDate(b)));
  const courses = (lms.data?.enrollments || []).map((e) => ({
    course_id: e.course.id, title: e.course.title, level: e.course.level, competency_ids: e.course.competency_ids || [], minutes: e.course.duration_minutes,
    started_at: e.started_at, completed_at: e.completed_at, last_activity_at: e.last_activity_at, retest: e.retest,
    completed: e.training.completed, total: e.training.total, percent: e.training.percent, next_lesson: e.training.next_lesson_title || '',
    modules: e.training.modules.map(({ title, completed, total, percent }) => ({ title, completed, total, percent })),
    lessons: e.training.lessons.map(({ title, completed_at, attempts, first_percent, best_percent }) => ({ title, completed_at, attempts, first_percent, best_percent })),
  })).sort((a, b) => Number(Boolean(a.completed_at)) - Number(Boolean(b.completed_at)) || time(b.started_at) - time(a.started_at));
  const tracks = buildTracks(tests, courses, lms.data?.catalogue || []);
  const events = [];
  const event = (at, kind, title, text = '', admin = false) => { if (at) events.push({ at, kind, title, text, admin }); };
  for (const s of ats?.stage_history || []) if (!s.first) event(s.at, 'ats', `Moved to ${s.stage}`, 'Seen in the ATS import', true);
  for (const t of tests) {
    if (isScored(t)) event(t.submitted_at || t.scored_at, 'test', `${t.role_name} test: ${t.overall_pct}%`, t.readiness_label || '');
    else if (t.status === 'submitted') event(t.submitted_at, 'test', `${t.role_name} test submitted`, 'Being scored');
    else event(t.created_at, 'test', `${t.role_name} test assigned`, '');
  }
  for (const c of courses) {
    event(c.started_at, 'course', `Course assigned: ${c.title}`, `${c.total} lessons`);
    event(c.completed_at, 'course', `Course finished: ${c.title}`, '');
  }
  events.sort((a, b) => time(b.at) - time(a.at));
  const path = ats
    ? { source: 'ATS', steps: ATS_PATH, index: ATS_PATH.indexOf(ats.stage), side: ['On hold', 'Rejected'].includes(ats.stage) ? ats.stage : '' }
    : { source: 'ECOD', steps: ECOD_PATH.map(([, l]) => l), index: ECOD_PATH.findIndex(([k]) => k === (detail?.person.stage || person.ecod?.stage)), side: '' };
  return {
    key: person.key, name: ats?.name || detail?.person.name || person.ecod?.name || '',
    role: tracks[0]?.role_name || detail?.person.target_role || ats?.role || '',
    sources: { ecod: ecod.state, lms: lms.state }, path, tracks, tests, courses, weeks: weekly(courses, now), events,
    insights: buildInsights({ tests, tracks, courses, ats, linked: Boolean(person.ecod), now }),
    next: nextStep({ tests, courses, tracks, urls, now }), training_access: lms.data?.access || null,
    admin: {
      ats: ats && { ...ats, stage_history: undefined }, link: person.link, suggestion: person.suggestion,
      ecod: person.ecod && { id: person.ecod.id, name: person.ecod.name, email: person.ecod.email, has_account: person.ecod.has_account },
    },
  };
}

/**
 * What the candidate may see, listed field by field so that anything added to
 * the journey later stays private until it is added here on purpose.
 */
export function forCandidate(j) {
  const test = (t) => ({ id: t.id, role_id: t.role_id, role_name: t.role_name, status: t.status, created_at: t.created_at, scheduled_at: t.scheduled_at,
    submitted_at: t.submitted_at, scored_at: t.scored_at, overall_pct: t.overall_pct, readiness_key: t.readiness_key, readiness_label: t.readiness_label, question_count: t.question_count });
  const path = j.path.source === 'ATS'
    ? { source: 'ATS', steps: CANDIDATE_PATH, index: j.path.index < 0 ? -1 : Math.max(0, j.path.index - 1), side: { 'On hold': 'On hold', Rejected: 'Closed' }[j.path.side] || '' }
    : j.path;
  return {
    key: j.key, name: j.name, role: j.role, sources: j.sources, path,
    tracks: j.tracks.map((t) => ({ role_id: t.role_id, role_name: t.role_name, change: t.change, bands: t.bands, skills: t.skills,
      scored: t.scored.map(test), first: t.first && test(t.first), latest: t.latest && test(t.latest) })),
    tests: j.tests.map(test), courses: j.courses, weeks: j.weeks,
    events: j.events.filter((e) => !e.admin).map(({ at, kind, title, text }) => ({ at, kind, title, text })),
    insights: j.insights.filter((i) => !i.admin).map(({ key, tone, title, evidence }) => ({ key, tone, title, evidence })), next: j.next,
  };
}
