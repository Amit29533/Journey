/**
 * Insights are plain rules over recorded facts, never a guess: each one carries
 * the evidence it was drawn from. `admin: true` marks the ones only staff see.
 */
export const DAY = 864e5;
export const STALL_DAYS = 14;
const time = (v) => (v ? Date.parse(v) || 0 : 0);
const days = (from, now) => Math.floor((now - time(from)) / DAY);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const listOf = (names, max = 3) => names.slice(0, max).join(', ') + (names.length > max ? ` and ${names.length - max} more` : '');
const pct = (n) => `${Math.round(n * 10) / 10}%`;
const date = (v) => new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const isScored = (t) => typeof t.overall_pct === 'number';
export const testDate = (t) => t.submitted_at || t.scored_at || t.started_at || t.scheduled_at || t.created_at;
/** Days without learning activity on an unfinished course, or null when nothing is stalled. */
export function stalledFor(courses, now) {
  const open = courses.filter((c) => c.total && c.completed < c.total);
  if (!open.length) return null;
  const last = Math.max(...courses.map((c) => time(c.last_activity_at) || time(c.started_at)));
  const quiet = last ? Math.floor((now - last) / DAY) : 0;
  return quiet >= STALL_DAYS ? quiet : null;
}
/** True when every course is finished after the last score and no test is open. */
export function retestReady(tests, courses) {
  const scored = tests.filter(isScored);
  if (!scored.length || !courses.length || tests.some((t) => ['assigned', 'in_progress', 'submitted'].includes(t.status))) return false;
  const last = Math.max(...scored.map((t) => time(testDate(t))));
  return courses.every((c) => c.completed_at) && courses.some((c) => time(c.completed_at) > last);
}

export function buildInsights({ tests, tracks, courses, ats, linked, now }) {
  const out = [];
  const add = (key, tone, title, evidence, admin = false) => out.push({ key, tone, title, evidence, admin });
  const track = tracks[0];

  if (track?.scored.length > 1) {
    const { first, latest, change } = track;
    const span = `${pct(first.overall_pct)} on ${date(testDate(first))}, ${pct(latest.overall_pct)} on ${date(testDate(latest))} (${track.role_name})`;
    if (change >= 1) add('score_up', 'good', `Score up ${Math.round(change * 10) / 10} points since the first test`, span);
    else if (change <= -1) add('score_down', 'watch', `Score down ${Math.round(-change * 10) / 10} points since the first test`, span);
    else add('score_flat', 'watch', 'Score unchanged since the first test', span);
  }
  if (track?.latest) {
    const closed = track.skills.filter((s) => s.first_gap > 0 && s.gap !== null && s.gap <= 0);
    if (closed.length) add('gaps_closed', 'good', `${plural(closed.length, 'skill gap')} closed`, listOf(closed.map((s) => s.name)));
    const critical = track.skills.filter((s) => s.status === 'critical_gap');
    if (critical.length) add('critical', 'act', `${plural(critical.length, 'critical gap')} left`, listOf(critical.map((s) => `${s.name} (level ${s.level}, target ${s.target})`)));
    const uncovered = track.skills.filter((s) => s.gap > 0 && !s.course);
    if (uncovered.length) {
      const offered = uncovered.filter((s) => s.suggestion);
      add('uncovered', 'act', `${plural(uncovered.length, 'gap')} with no course assigned`,
        `${listOf(uncovered.map((s) => s.name))}. ${offered.length ? `Available course: ${offered[0].suggestion.title}` : `No published course covers ${uncovered.length === 1 ? 'it' : 'them'} yet`}`);
    }
    const remains = track.skills.filter((s) => s.state === 'still_open');
    if (remains.length) add('still_open', 'watch', `${plural(remains.length, 'gap')} still open after the course`, `${listOf(remains.map((s) => s.name))}. The course was finished before the latest test`);
    const strong = track.skills.filter((s) => s.gap !== null && s.gap <= 0).sort((a, b) => b.pct - a.pct);
    if (strong.length) add('strengths', 'good', `Strongest in ${strong[0].name}`, strong.slice(0, 3).map((s) => `${s.name} ${pct(s.pct)}`).join(', '));
  }
  if (retestReady(tests, courses)) add('retest', 'act', 'Ready for a retest', 'Every assigned course was finished after the latest score, and no test is open');

  const quiet = stalledFor(courses, now);
  if (quiet !== null) add('stalled', 'act', `No learning activity for ${quiet} days`, courses.filter((c) => c.completed < c.total).map((c) => `${c.title}: ${c.completed} of ${c.total} lessons`).join('; '));
  const left = courses.reduce((n, c) => n + c.total - c.completed, 0);
  const recent = courses.flatMap((c) => c.lessons).filter((l) => l.completed_at && now - time(l.completed_at) < 28 * DAY).length;
  if (left && recent >= 3 && quiet === null) {
    const weeks = Math.max(1, Math.ceil(left / (recent / 4)));
    add('pace', 'info', `About ${plural(weeks, 'week')} of learning left at this pace`, `${plural(recent, 'lesson')} in the last 4 weeks, ${left} to go`);
  }
  const checks = courses.flatMap((c) => c.lessons).filter((l) => typeof l.first_percent === 'number' && typeof l.best_percent === 'number');
  if (checks.length >= 3) {
    const mean = (k) => checks.reduce((n, l) => n + l[k], 0) / checks.length;
    const firstTry = mean('first_percent'), best = mean('best_percent');
    if (best - firstTry >= 25) add('retries', 'watch', 'Lesson checks are passed on retries', `First try averages ${Math.round(firstTry)}%, best ${Math.round(best)}% over ${plural(checks.length, 'check')}. A first-try score is closer to exam conditions`);
    else if (firstTry >= 80) add('first_try', 'good', 'Lesson checks are passed first time', `First try averages ${Math.round(firstTry)}% over ${plural(checks.length, 'check')}`);
  }

  // Staff only from here.
  const waiting = tests.filter((t) => t.status === 'submitted');
  if (waiting.length) add('waiting', 'act', 'A test is waiting to be scored', waiting.map((t) => `${t.role_name}, submitted ${plural(days(t.submitted_at, now), 'day')} ago`).join('; '), true);
  const flagged = tests.filter((t) => ['review', 'high'].includes(t.integrity?.level));
  if (flagged.length) add('integrity', 'watch', 'Exam integrity needs a look', flagged.map((t) => `${t.role_name}, ${date(testDate(t))}: ${(t.integrity.reasons || []).slice(0, 2).join(', ') || t.integrity.level}`).join('; '), true);
  if (ats) {
    const band = track?.latest?.readiness_key;
    const at = ats.stage;
    if (['Interview', 'Offer', 'Hired'].includes(at) && band === 'not_ready') add('ahead', 'watch', `ATS stage is ${at}, but the latest band is ${track.latest.readiness_label}`, `${pct(track.latest.overall_pct)} on ${date(testDate(track.latest))}`, true);
    if (['Sourced', 'Contacted', 'Screening', 'Training'].includes(at) && band === 'enterprise_ready') add('ready', 'good', 'Ready to move to interview', `${track.latest.readiness_label} at ${pct(track.latest.overall_pct)}, while the ATS stage is still ${at}`, true);
    if (at === 'Training' && linked && !courses.length) add('no_course', 'act', 'In Training with no course assigned', 'The ATS says Training, and the LMS has no course for this person', true);
    if (at === 'Training' && !linked) add('no_ecod', 'act', 'In Training with no ECOD record linked', 'Link the ECOD record to bring in tests and courses', true);
  }
  const order = { act: 0, watch: 1, good: 2, info: 3 };
  return out.sort((a, b) => order[a.tone] - order[b.tone]);
}
