import { $, $$, ago, api, arcs, avatar, bar, busy, chip, day, fillOnView, html, icon, paint, plural, signed, toast, when } from './ui.js';
import { mountBoard } from './charts.js';

const VIEWS = [['results', 'With results'], ['attention', 'Needs attention'], ['ready', 'Ready for interview'], ['training', 'In training'], ['all', 'Everyone']];
const FLAG = { stalled: ['Learning has stopped', 'clock'], waiting: ['Test to score', 'test'], retest: ['Ready for a retest', 'test'], ready: ['Ready for interview', 'flag'], unlinked: ['Link ECOD record', 'link'] };
const BANDS = [['ready', 'enterprise_ready'], ['near', 'development_needed'], ['far', 'not_ready']];
const state = { view: 'results', q: '', sort: 'recent', page: 0 };
const people = (n) => plural(n, 'person').replace('persons', 'people');

const row = (r) => html`<li><a class="person" href="#p-${r.key}">${avatar(r.name, r.band_key)}
  <span class="who"><b>${r.name}</b><small>${r.in_ats ? r.key : 'Not in the ATS list'}${r.role ? `, ${r.role}` : ''}</small></span>
  <span class="stage">${r.stage ? chip(r.stage, '', 'stage') : ''}</span>
  <span class="score">${r.score === null ? html`<small>No score</small>` : html`<b>${r.score}%</b><small>${r.band}</small>`}</span>
  <span class="move">${r.change === null ? '' : html`<span class="${r.change < 0 ? 'fell' : 'rose'}">${icon(r.change < 0 ? 'down' : 'up')}${signed(r.change)}</span>`}</span>
  <span class="learn">${r.learning === null ? '' : html`${bar(r.learning, 'Lessons finished', r.learning === 100 ? 'done' : '')}<small>${r.learning}% of lessons</small>`}</span>
  <span class="last"><small>${r.last_activity_at ? ago(r.last_activity_at) : ''}</small></span>
  <span class="flags">${r.flags.map((f) => chip(FLAG[f][0], f === 'ready' ? 'ready' : 'near', FLAG[f][1]))}</span></a></li>`;

export async function listPage(root) {
  paint(root, html`<section class="hero short">${arcs}<div class="wrap"><h1>Everyone's journey</h1><p class="lede" id="count"></p><div id="board"></div><p class="key" id="bands"></p></div></section>
    <div class="wrap body"><section class="card list"><div class="tools"><div class="field">${icon('search')}<input id="q" type="search" aria-label="Search everyone" placeholder="Search by name, Anthro ID, email or company" value="${state.q}"></div>
      <select id="sort" aria-label="Sort by">${[['recent', 'Latest activity'], ['score', 'Highest score'], ['change', 'Most improved'], ['name', 'Name']].map(([k, l]) => html`<option value="${k}" ${state.sort === k ? html`selected` : ''}>${l}</option>`)}</select></div>
      <div class="tabs" role="group" aria-label="Show"></div><div id="list" aria-live="polite"><div class="skeleton rows"></div></div></section></div>`);
  let turn = 0, drawn = false;
  const tabs = $('.tabs', root);
  paint(tabs, html`<i class="glider"></i>${VIEWS.map(([k, l]) => html`<button data-view="${k}">${l}<span></span></button>`)}`);
  /** One pill slides under the chosen tab instead of jumping. */
  const glide = () => {
    const on = $('[aria-pressed=true]', tabs), pill = $('.glider', tabs);
    pill.hidden = !on; if (!on || !on.offsetWidth) return;
    pill.style.transform = `translate(${on.offsetLeft}px,${on.offsetTop}px)`; pill.style.width = `${on.offsetWidth}px`; pill.style.height = `${on.offsetHeight}px`;
    requestAnimationFrame(() => pill.classList.add('ready'));
  };
  new ResizeObserver(glide).observe(tabs);
  const load = async (enter = false) => {
    const mine = turn += 1;
    let d;
    try { d = await api(`/admin/people?${new URLSearchParams(state)}`); }
    catch (err) { if (mine === turn) { if (err.status === 401) return location.reload(); paint($('#list', root), html`<p class="notice" role="alert">${icon('alert')}${err.message}</p>`); } return undefined; }
    if (mine !== turn || !$('#list', root)) return undefined;
    if (!drawn) {
      drawn = true;
      $('#count', root).textContent = d.board.length ? `${people(d.board.length)} scored so far. Each face sits at their latest test score.` : `${people(d.counts.all)}. Scores appear here after the first test.`;
      if (d.board.length) {
        mountBoard($('#board', root), d.board);
        paint($('#bands', root), html`${BANDS.map(([tone, key]) => { const some = d.board.find((p) => p.band_key === key); return some ? html`<span><i class="k ${tone}"></i>${some.band}<b>${d.board.filter((p) => p.band_key === key).length}</b></span>` : ''; })}`);
      }
    }
    for (const b of $$('button', tabs)) { b.setAttribute('aria-pressed', !state.q && state.view === b.dataset.view); $('span', b).textContent = d.counts[b.dataset.view].toLocaleString(); }
    glide();
    const down = [d.sources.ecod !== 'ok' && 'ECOD', d.sources.lms !== 'ok' && 'the LMS'].filter(Boolean);
    const pages = Math.ceil(d.total / d.page_size);
    paint($('#list', root), html`${down.length ? html`<p class="notice" role="alert">${icon('alert')}<span>${down.join(' and ')} cannot be read right now, so scores or learning may be missing. <a href="#settings">Check connections</a></span></p>` : ''}
      ${d.rows.length ? html`<div class="heads" aria-hidden="true"><span></span><span>Name</span><span>Stage</span><span>Latest score</span><span>Change</span><span>Learning</span><span>Last active</span><span>To do</span></div><ul class="people ${enter ? 'enter' : ''}">${d.rows.map(row)}</ul>
        ${pages > 1 ? html`<nav class="pager" aria-label="Pages"><button class="btn plain" data-page="${d.page - 1}" ${d.page ? '' : html`disabled`}>Previous</button><span>Page ${d.page + 1} of ${pages}</span><button class="btn plain" data-page="${d.page + 1}" ${d.page + 1 < pages ? '' : html`disabled`}>Next</button></nav>` : ''}`
      : html`<div class="empty">${icon('people')}<h2>${state.q ? `Nobody matches "${state.q}"` : state.view === 'all' || state.view === 'results' ? 'Nobody here yet' : 'Nobody in this group'}</h2><p>${state.q ? 'Try part of a name or an Anthro ID.' : d.counts.all ? 'Choose Everyone to see the full list.' : 'Add people in Settings.'}</p>${!state.q && !d.counts.all ? html`<a class="btn" href="#settings">Open settings</a>` : ''}</div>`}`);
    if (enter) fillOnView($('#list', root));
    return undefined;
  };
  let wait;
  $('#q', root).oninput = (e) => { clearTimeout(wait); wait = setTimeout(() => { state.q = e.target.value.trim(); state.page = 0; load(); }, 250); };
  $('#sort', root).onchange = (e) => { state.sort = e.target.value; state.page = 0; load(); };
  $('.list', root).onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.view) { state.view = b.dataset.view; state.q = ''; $('#q', root).value = ''; state.page = 0; load(true); }
    if (b.dataset.page) { state.page = Number(b.dataset.page); load(true).then(() => $('.list', root).scrollIntoView()); }
  };
  await load(true);
}

export async function settingsPage(root) {
  const d = await api('/admin/settings');
  const source = (name, s) => html`<li><span class="lamp ${s.state}"></span><span><b>${name}</b><br>${s.state === 'ok' ? `Connected, ${people(s.count)}` : s.state === 'off' ? 'Not set up yet' : 'Not answering right now'}</span></li>`;
  paint(root, html`<section class="hero short">${arcs}<div class="wrap"><h1>Settings</h1><p class="lede">Who is on the site, and who can see everyone.</p></div></section><div class="wrap body"><div class="cols even"><div>
    <section class="card"><h2>Add or update one person</h2><p class="lede">Copy these from their page in the ATS. The email of their ECOD account joins their tests and courses automatically.</p>
      <form id="one" class="fields"><div><label for="one-id">Anthro ID</label><input id="one-id" required placeholder="Anthro0000" autocomplete="off"></div><div><label for="one-name">Name</label><input id="one-name" required autocomplete="off"></div>
        <div><label for="one-email">Email, if known</label><input id="one-email" type="email" autocomplete="off"></div><div><label for="one-stage">Stage</label><select id="one-stage">${['Training', 'Sourced', 'Contacted', 'Screening', 'Interview', 'Offer', 'Hired', 'On hold', 'Rejected'].map((s) => html`<option>${s}</option>`)}</select></div><button class="btn">${icon('plus')}Save person</button></form></section>
    <section class="card"><h2>Add many from the ATS</h2><p class="lede">${d.ats.count ? `${people(d.ats.count)} here, last updated ${when(d.ats.imported_at)}.` : 'No list yet.'} One person per line, under this heading line: <code>ID,Name,Email,Stage</code></p>
      <label for="paste">Paste the list</label><textarea id="paste" rows="6" spellcheck="false"></textarea>
      <div class="row"><button class="btn" id="check">Check list</button><label class="btn plain file">${icon('copy')}Choose a file<input id="file" type="file" accept=".csv,.json,text/csv,application/json"></label></div><div id="preview" aria-live="polite"></div></section></div><div>
    <section class="card"><h2>Connections</h2><ul class="found">${source('ECOD tests', d.sources.ecod)}${source('LMS courses', d.sources.lms)}</ul></section>
    <section class="card"><h2>Admins</h2><p class="lede">These Gmail addresses can see everyone. Keep the list the same as the people who can open the ATS.</p><ul class="found" id="admins"></ul>
      <form id="add"><label for="email">Add a Gmail address</label><div class="row"><input id="email" type="email" required autocomplete="off"><button class="btn">${icon('plus')}Add</button></div></form></section>
    ${d.log.length ? html`<section class="card"><h2>Recent changes</h2><ol class="history">${d.log.slice(0, 8).map((l) => html`<li><span class="badge">${icon('clock')}</span><div><h3>${l.text}</h3><p>${when(l.at)}, ${l.who}</p></div></li>`)}</ol></section>` : ''}</div></div></div>`);
  const admins = (list) => paint($('#admins', root), html`${list.map((a) => html`<li>${avatar(a.email)}<span><b>${a.email}</b><br>${a.owner ? 'Set in the site configuration' : `Added ${day(a.at)} by ${a.by}`}</span>${a.owner ? '' : html`<button class="btn plain" data-remove="${a.email}">Remove</button>`}</li>`)}`);
  admins(d.admins);
  $('#admins', root).onclick = (e) => { const b = e.target.closest('[data-remove]'); if (b) busy(b, async () => { admins((await api('/admin/admins', { email: b.dataset.remove, remove: true })).admins); toast('Admin removed.'); }); };
  $('#add', root).onsubmit = (e) => { e.preventDefault(); busy($('button', e.target), async () => { admins((await api('/admin/admins', { email: $('#email', root).value })).admins); e.target.reset(); toast('Admin added.'); }); };
  $('#one', root).onsubmit = (e) => { e.preventDefault(); busy($('button', e.target), async () => {
    const id = $('#one-id', root).value.trim();
    await api('/admin/import', { commit: true, file: JSON.stringify([{ id, name: $('#one-name', root).value, email: $('#one-email', root).value, stage: $('#one-stage', root).value }]) });
    toast(`${id} saved.`); location.hash = `#p-${id}`;
  }); };
  $('#file', root).onchange = async (e) => { const f = e.target.files[0]; if (f) { $('#paste', root).value = await f.text(); $('#check', root).click(); } };
  $('#check', root).onclick = (e) => busy(e.target, async () => {
    const file = $('#paste', root).value, r = await api('/admin/import', { file });
    paint($('#preview', root), html`<div class="preview"><h3>${people(r.total)} found</h3><p>${r.added} new, ${r.changed} changed, ${r.same} unchanged.</p>
      ${r.missing ? html`<p class="soft">${people(r.missing)} already here but not in this list will stay.</p><label class="tick"><input type="checkbox" id="gone"> This is the full ATS list, so remove them. ATS, ECOD and LMS records are not changed.</label>` : ''}
      ${r.problem_count ? html`<details><summary>${plural(r.problem_count, 'row')} to look at</summary><ul>${r.problems.map((p) => html`<li>${p}</li>`)}</ul></details>` : ''}<button class="btn" id="save">Save list</button></div>`);
    $('#save', root).onclick = (ev) => busy(ev.target, async () => { await api('/admin/import', { file, commit: true, remove_missing: Boolean($('#gone', root)?.checked) }); toast('ATS list saved.'); settingsPage(root); });
  });
}
