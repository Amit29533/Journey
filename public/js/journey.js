import { $, api, arcs, avatar, bar, busy, chip, cover, day, fillOnView, html, icon, paint, toast, TONE, when } from './ui.js';
import { mountClimb, skillBar } from './charts.js';

const STATUS = { assigned: 'Assigned', in_progress: 'In progress', submitted: 'Being scored', scored: 'Scored', validated: 'Validated' };
const STATE = {
  met: () => '', untested: () => 'Not covered by a test yet', uncovered: () => 'No course covers this yet',
  suggested: (s) => `Course available: ${s.suggestion.title}`, learning: (s) => `Learning now: ${s.course.title}, ${s.course.percent}%`,
  retest: () => 'Course finished, ready to retest', still_open: () => 'Still open after the course',
};
const GLYPH = { score_up: 'up', score_down: 'down', score_flat: 'target', gaps_closed: 'check', critical: 'alert', uncovered: 'book', still_open: 'target', strengths: 'flag', retest: 'test', stalled: 'clock', pace: 'clock',
  retries: 'test', first_try: 'check', waiting: 'test', integrity: 'shield', ahead: 'alert', ready: 'flag', no_course: 'book', no_ecod: 'link' };
const EVENT = { test: 'test', course: 'book', ats: 'stage' };
const lessons = (j) => ({ done: j.courses.reduce((n, c) => n + c.completed, 0), total: j.courses.reduce((n, c) => n + c.total, 0) });

function finding(j) {
  const track = j.tracks[0], l = lessons(j);
  if (track?.change >= 1) return `Your score is up ${track.change} points`;
  if (track?.latest) return `Your latest score is ${track.latest.overall_pct}%`;
  return l.total ? `${l.done} of ${l.total} lessons finished` : 'Your journey starts here';
}
function facts(j) {
  const track = j.tracks[0], l = lessons(j), tested = track?.skills.filter((s) => s.pct !== null) || [];
  return [track?.latest?.readiness_label && chip(track.latest.readiness_label, TONE[track.latest.readiness_key]),
    track?.change ? chip(`${track.change > 0 ? '+' : '\u2212'}${Math.abs(track.change)} points`, '', track.change > 0 ? 'up' : 'down') : '',
    tested.length ? chip(`${tested.filter((s) => s.gap <= 0).length} of ${tested.length} skills on target`, '', 'target') : '',
    l.total ? chip(`${l.done} of ${l.total} lessons`, '', 'book') : ''];
}
const stages = (p) => html`<ol class="stages" aria-label="Stage in ${p.source}">${p.steps.map((s, i) => html`<li class="${i < p.index ? 'past' : i === p.index ? 'here' : ''}" ${i === p.index ? html`aria-current="step"` : ''}><span>${s}</span></li>`)}</ol>${p.side ? html`<p class="side">${p.side}</p>` : ''}`;

export function journeyPage(j, { admin = false } = {}) {
  const down = [j.sources.ecod !== 'ok' && 'Tests (ECOD)', j.sources.lms !== 'ok' && 'Courses (LMS)'].filter(Boolean);
  const track = j.tracks[0], unlinked = admin && !j.admin.ecod, scored = j.tracks.some((t) => t.latest);
  const records = admin ? html`<section class="card o5" id="records"></section>` : '';
  return html`<section class="hero">${arcs}<div class="wrap">
      ${admin ? html`<a class="back" href="#">${icon('back')}Everyone</a>` : ''}
      <div class="id">${avatar(j.name, track?.latest?.readiness_key, 'large')}<div><h1>${admin ? j.name : finding(j)}</h1><p>${admin ? j.role || 'No track yet' : `${j.name}${j.role ? `, ${j.role}` : ''}`}</p></div></div>
      <div class="facts">${facts(j)}</div>
      ${j.tests.length || j.courses.length ? html`${j.tracks.length > 1 ? html`<label class="pick">Track <select id="track">${j.tracks.map((t, i) => html`<option value="${i}">${t.role_name}</option>`)}</select></label>` : ''}<div id="climb"></div>` : ''}
      ${stages(j.path)}</div></section>
    <div class="wrap body">
      <section class="next card"><span class="badge">${icon(j.courses.length && /lesson|course/i.test(j.next.title) ? 'book' : 'test')}</span><div><h2>${j.next.title}</h2><p>${j.next.detail}</p>${admin ? html`<small>This is the next step the candidate sees.</small>` : ''}</div>
        ${j.next.href && !admin ? html`<a class="btn gold" href="${j.next.href}" target="_blank" rel="noopener">${j.next.action}${icon('arrow')}</a>` : ''}</section>
      ${down.length ? html`<p class="notice" role="alert">${icon('alert')}${down.join(' and ')} cannot be read right now, so this page may be incomplete. Nothing is lost.</p>` : ''}
      ${unlinked ? records : ''}
      <div class="cols"><div>
        ${scored ? html`<section class="card o2" id="skills"></section>` : ''}
        <section class="card o3"><h2>Courses</h2>${j.courses.length ? j.courses.map((c) => html`<article class="course">${cover(c.course_id, c.title)}<div><h3>${c.title}</h3><p>${c.completed_at ? html`${icon('check')}Finished ${day(c.completed_at)}` : `${c.completed} of ${c.total} lessons`}</p>${bar(c.percent, 'Finished', c.completed_at ? 'done' : '')}</div>
          <details><summary>Lessons and quiz scores</summary><ul class="lessons">${c.lessons.map((l) => html`<li class="${l.completed_at ? 'done' : ''}"><span class="tickbox">${l.completed_at ? icon('check') : ''}</span><span>${l.title}<small>${day(l.completed_at) || 'Not finished yet'}</small></span>${l.best_percent === null ? '' : html`<span class="n"><b>${l.best_percent}%</b><small>first try ${l.first_percent ?? l.best_percent}%</small></span>`}</li>`)}</ul></details></article>`)
          : html`<div class="empty">${icon('book')}<p>No course is assigned yet.</p></div>`}</section>
        ${j.events.length ? html`<section class="card o6"><h2>History</h2><ol class="history">${j.events.slice(0, 30).map((e) => html`<li><span class="badge">${icon(EVENT[e.kind] || 'flag')}</span><div><h3>${e.title}</h3><p>${[day(e.at), e.text].filter(Boolean).join('. ')}</p></div></li>`)}</ol></section>` : ''}
      </div><div>
        <section class="card o1"><h2>Insights</h2>${j.insights.length ? html`<ul class="insights">${j.insights.map((i) => html`<li class="${i.tone}"><span class="badge">${icon(GLYPH[i.key] || 'flag')}</span><div><h3>${i.title}</h3><p>${i.evidence}</p>${i.admin ? html`<small>${icon('shield')}Only admins see this</small>` : ''}</div></li>`)}</ul>`
          : html`<div class="empty">${icon('flag')}<p>Insights appear after the first test or lesson.</p></div>`}</section>
        <section class="card o4"><h2>Tests</h2>${j.tests.length ? html`<ul class="tests">${[...j.tests].reverse().map((t) => html`<li><div><h3>${t.role_name}</h3><p>${t.status === 'assigned' && t.scheduled_at ? when(t.scheduled_at) : day(t.submitted_at || t.scored_at || t.created_at)}</p></div>${t.overall_pct === null ? chip(STATUS[t.status] || t.status) : html`<div class="n"><b>${t.overall_pct}%</b>${chip(t.readiness_label || 'Scored', TONE[t.readiness_key])}</div>`}</li>`)}</ul>`
          : html`<div class="empty">${icon('test')}<p>No test is assigned yet.</p></div>`}</section>
        ${admin && !unlinked ? records : ''}
      </div></div>
    </div>`;
}
const skillsPart = (track) => {
  const below = track.skills.filter((s) => s.gap > 0).length;
  return html`<h2>Skills</h2><p class="lede">${below ? `${below} of ${track.skills.length} below the target level` : 'Every tested skill is on target'}</p>
    <p class="key"><span><i class="k on"></i>On target</span>${below ? html`<span><i class="k off"></i>Below target</span>` : ''}<span><i class="k first"></i>First test</span><span><i class="k goal"></i>Target</span></p>
    <ul class="skills">${track.skills.map((s) => html`<li><div><h3>${s.name}</h3><b>${s.pct === null ? '' : `${s.pct}%`}</b></div>${skillBar(s)}${s.state === 'met' ? '' : html`<p>${STATE[s.state](s)}</p>`}</li>`)}</ul>`;
};

export function mountJourney(root, j) {
  const show = (i) => {
    const track = j.tracks[i], old = $('#climb', root);
    if (old) { const fresh = old.cloneNode(false); old.replaceWith(fresh); mountClimb(fresh, { track, weeks: j.weeks }); }
    if ($('#skills', root)) paint($('#skills', root), track?.latest ? skillsPart(track) : html`<h2>Skills</h2><div class="empty">${icon('target')}<p>This track has no scored test yet.</p></div>`);
  };
  show(0);
  fillOnView(root);
  $('#track', root)?.addEventListener('change', (e) => show(Number(e.target.value)));
}

/** ATS facts, the ECOD link and sign-in controls on an admin's view of a person. */
export function mountRecords(root, j, reload) {
  const { ats, ecod, link, suggestion, access } = j.admin;
  const node = $('#records', root), base = `/admin/people/${encodeURIComponent(j.key)}`;
  const fact = (label, value) => (value || value === 0 ? html`<div><dt>${label}</dt><dd>${value}</dd></div>` : '');
  paint(node, html`<h2>${ecod ? 'Records and sign-in' : 'Link this person to ECOD'}</h2>
    ${ecod ? '' : html`<p class="lede">Tests and courses appear as soon as the records are linked.</p>
      ${suggestion ? html`<div class="match">${avatar(suggestion.name)}<div><h3>${suggestion.name}</h3><p>Same name in ECOD${suggestion.email ? `, ${suggestion.email}` : ''}</p></div><button class="btn" data-link="${suggestion.id}">This is the same person</button></div>` : ''}
      <form id="find"><label for="find-q">Find an ECOD record</label><div class="row"><input id="find-q" autocomplete="off" placeholder="Name or email"><button class="btn plain">${icon('search')}Search</button></div></form><ul id="found" class="found"></ul>`}
    ${ats ? html`<dl>${fact('Anthro ID', ats.id)}${fact('Stage', ats.stage)}${fact('Company', ats.company)}${fact('Experience', ats.experience_years !== null && `${ats.experience_years} years`)}${fact('Location', ats.location)}${fact('Profile score', ats.profile_score)}${fact('Email', ats.email)}
      ${ats.linkedin ? html`<div><dt>LinkedIn</dt><dd><a href="${ats.linkedin}" target="_blank" rel="noopener noreferrer">Open profile</a></dd></div>` : ''}</dl>` : html`<p class="lede">In ECOD, but not in the ATS list yet. Add their Anthro ID in <a href="#settings">Settings</a>.</p>`}
    ${ecod && ats ? html`<div class="block"><h3>${icon('link')}ECOD record</h3><p>${ecod.name}${ecod.email ? `, ${ecod.email}` : ''}. ${link === 'email' ? 'Matched because both have the same email.' : 'Linked by an admin.'}</p><button class="btn plain" data-unlink>Remove link</button></div>` : ''}
    <div class="block"><h3>${icon('key')}Sign-in</h3>${ats ? html`<p>${access.password_set_at ? `Password set ${day(access.password_set_at)}. Signs in with ${ats.id}.` : ecod?.has_account ? `Can sign in with their ECOD account. A link also lets them use ${ats.id}.` : 'Cannot sign in yet. Create a link and send it to them.'}${access.link_expires_at ? ` An unused link is valid until ${day(access.link_expires_at)}.` : ''}</p>
      <div class="row"><button class="btn" data-invite>${access.password_set_at ? 'Create reset link' : 'Create sign-in link'}</button>${access.password_set_at || access.link_expires_at ? html`<button class="btn plain" data-revoke>Remove sign-in</button>` : ''}</div><div id="invite"></div>`
      : html`<p>${ecod.has_account ? 'Signs in with their ECOD account.' : 'Has no active ECOD login.'}</p>`}</div>`);
  const linkTo = (button, id, done) => busy(button, async () => { await api(`${base}/link`, { ecod_id: id }); toast(done); reload(); });
  node.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.link) linkTo(b, b.dataset.link, 'ECOD record linked.');
    if ('unlink' in b.dataset) linkTo(b, null, 'Link removed.');
    if ('revoke' in b.dataset) {
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Click again to remove'; return; }
      busy(b, async () => { await api(`${base}/revoke`, {}); toast('Sign-in removed and all sessions ended.'); reload(); });
    }
    if ('invite' in b.dataset) busy(b, async () => {
      const made = await api(`${base}/sign-in-link`, {});
      paint($('#invite', node), html`<label for="invite-url">Send this to ${j.name} only. It works once, until ${day(made.expires_at)}.</label><div class="row"><input id="invite-url" readonly value="${made.url}"><button class="btn plain" data-copy>${icon('copy')}Copy</button></div>`);
      $('#invite-url', node).select();
    });
    if ('copy' in b.dataset) navigator.clipboard.writeText($('#invite-url', node).value).then(() => toast('Link copied.'), () => { $('#invite-url', node).select(); toast('Press Ctrl+C to copy the selected link.'); });
  };
  $('#find', node)?.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('button', e.target), async () => {
      const { people } = await api(`/admin/ecod?q=${encodeURIComponent($('#find-q', node).value)}`);
      paint($('#found', node), html`${people.length ? people.map((p) => html`<li>${avatar(p.name)}<span><b>${p.name}</b><br>${p.email || 'No email'}</span><button class="btn plain" data-link="${p.id}">Link</button></li>`) : html`<li>No unlinked ECOD record matches.</li>`}`);
    });
  });
}
