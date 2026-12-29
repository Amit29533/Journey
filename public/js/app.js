import { $, api, arcs, html, icon, paint, swap, toast } from './ui.js';
import { journeyPage, mountJourney, mountRecords } from './journey.js';
import { listPage, settingsPage } from './admin.js';

const main = $('#main');
let session = { user: null, sign_in: {} };

function header() {
  const u = session.user, on = (h) => (location.hash === h || (!h && /^(#p-.*)?$/.test(location.hash)) ? html`aria-current="page"` : '');
  $('#top').hidden = !u;
  paint($('#top'), u ? html`<div class="wrap"><a class="brand" href="#"><img src="/assets/mark.svg" alt="" width="46" height="32"><span>Anthro<i>Prime</i> <b>Journey</b></span></a>
    <nav>${u.kind === 'admin' ? html`<a href="#" ${on('')}>${icon('people')}<span>Everyone</span></a><a href="#settings" ${on('#settings')}>${icon('settings')}<span>Settings</span></a>` : ''}<button id="out" title="Sign out ${u.name || u.email || ''}">${icon('out')}<span>Sign out</span></button></nav></div>` : '');
  const out = $('#out'); if (out) out.onclick = async () => { await api('/logout', {}).catch(() => {}); location.replace('/'); };
}
const GOOGLE = html`<svg class="g" viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.640 9.200c0-.640-.060-1.250-.160-1.840H9v3.480h4.840a4.140 4.140 0 0 1-1.800 2.720v2.260h2.920c1.700-1.570 2.680-3.880 2.680-6.620z"/><path fill="#34A853" d="M9 18c2.430 0 4.470-.800 5.960-2.180l-2.920-2.260c-.800.540-1.840.860-3.040.860-2.340 0-4.320-1.580-5.030-3.700H.960v2.330A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.970 10.720a5.400 5.400 0 0 1 0-3.440V4.950H.960a9 9 0 0 0 0 8.100l3.010-2.330z"/><path fill="#EA4335" d="M9 3.580c1.320 0 2.500.450 3.440 1.350l2.580-2.590A9 9 0 0 0 .960 4.950l3.010 2.330C4.680 5.160 6.660 3.580 9 3.580z"/></svg>`;
const RISE = html`<svg class="rise" viewBox="0 0 520 250" aria-hidden="true"><defs><linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e3c999" stop-opacity=".34"/><stop offset="1" stop-color="#e3c999" stop-opacity="0"/></linearGradient></defs><path class="fade" fill="url(#dusk)" d="M10 226 130 186 250 196 370 108 500 34V250H10Z"/><path class="climb" pathLength="1" d="M10 226 130 186 250 196 370 108 500 34"/>${[[10, 226], [130, 186], [250, 196], [370, 108]].map(([x, y]) => html`<circle class="node" cx="${x}" cy="${y}" r="6"/>`)}<circle class="node last" cx="500" cy="34" r="10"/></svg>`;
const door = (inside) => html`<div class="door"><section class="hero">${arcs}<div class="wrap"><span class="brand"><img src="/assets/mark.svg" alt="" width="46" height="32"><span>Anthro<i>Prime</i> <b>Journey</b></span></span>${RISE}<div><h1>See how far you have come</h1><p class="lede">Your tests, courses and next step in one place.</p></div></div></section><section class="sign"><div class="card glasspane">${inside}</div></section></div>`;
const secret = (id, label, auto) => html`<label for="${id}">${label}</label><div class="field after"><input id="${id}" type="password" autocomplete="${auto}" required><button type="button" data-peek="${id}" aria-label="Show password" aria-pressed="false">${icon('eye')}</button></div>`;
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-peek]'); if (!b) return;
  const field = document.getElementById(b.dataset.peek), open = field.type === 'password';
  field.type = open ? 'text' : 'password'; b.setAttribute('aria-pressed', open); b.setAttribute('aria-label', open ? 'Hide password' : 'Show password');
});

function signIn(hash) {
  const person = /^#p-([A-Za-z0-9_-]{1,160})$/.exec(hash)?.[1] || '';
  const trouble = { '#not-allowed': 'That Google account is not on the admin list. Ask an admin to add it, or choose another account.', '#google-failed': 'Google sign-in did not finish. Please try again.' }[hash];
  const { google, dev, ecod } = session.sign_in;
  const team = html`<div class="team"><h2>${person ? `Open ${person}` : 'Admins'}</h2><p class="lede">${person ? 'Sign in with the Gmail you use for the ATS to see this journey.' : 'Use the Gmail you open the ATS with.'}</p>
    ${google ? html`<a class="btn plain" href="/api/google/start${person ? `?to=${person}` : ''}">${GOOGLE}Continue with Google</a>` : html`<p class="lede">Google sign-in is not set up yet.</p>`}
    ${dev ? html`<button class="btn plain" id="dev">${icon('people')}Continue as local admin</button>` : ''}</div>`;
  paint(main, door(html`${trouble ? html`<p class="notice" role="alert">${icon('alert')}${trouble}</p>` : ''}${person ? team : ''}
      <form id="login"><h2>Welcome back</h2><p class="lede">${ecod ? 'Use your Anthro ID, or the username or email you use for ECOD and the LMS.' : 'Use your Anthro ID.'}</p>
        <label for="id">Your ID</label><div class="field">${icon('people')}<input id="id" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Anthro0000" required></div>
        ${secret('password', 'Password', 'current-password')}
        <div id="otp-row" hidden><label for="otp">Authenticator code</label><input id="otp" inputmode="numeric" autocomplete="one-time-code"></div>
        <p class="error" role="alert"></p><button class="btn wide">See my journey${icon('arrow')}</button><p class="lede">First time here? Open the link your recruiter sent you.</p></form>
      ${person ? '' : team}`));
  $('#login').onsubmit = async (e) => {
    e.preventDefault(); const b = $('.btn', e.target), say = $('.error', e.target);
    b.disabled = true; say.textContent = '';
    try { await api('/login', { id: $('#id').value, password: $('#password').value, ...($('#otp').value ? { otp: $('#otp').value } : {}) }); await start(''); }
    catch (err) { if (err.code === 'OTP') { $('#otp-row').hidden = false; $('#otp').focus(); } say.textContent = err.message; }
    finally { b.disabled = false; }
  };
  if ($('#dev')) $('#dev').onclick = async () => { try { await api('/dev-admin', {}); await start(hash); } catch (err) { toast(err.message, true); } };
}

async function setPassword(id, token) {
  history.replaceState(null, '', '/'); // the one-time token should not stay in the address bar or history
  let person;
  try { person = await api('/password/open', { id, token }); }
  catch (err) { return paint(main, html`<div class="wrap plainpage"><h1>This link cannot be used</h1><p>${err.message}</p><a class="btn" href="/">Go to sign-in</a></div>`); }
  paint(main, door(html`<form id="set"><h2>Welcome, ${person.name}</h2><p class="lede">Choose a password. Next time, sign in with your ID <b>${person.id}</b> and this password.</p>
    <input type="text" value="${person.id}" autocomplete="username" readonly hidden>${secret('new', 'New password, at least 10 characters', 'new-password')}${secret('again', 'Same password again', 'new-password')}
    <p class="error" role="alert"></p><button class="btn wide">Save and open my journey${icon('arrow')}</button></form>`));
  $('#set').onsubmit = async (e) => {
    e.preventDefault(); const say = $('.error', e.target), b = $('.btn', e.target);
    if ($('#new').value !== $('#again').value) { say.textContent = 'The two passwords are different.'; return; }
    b.disabled = true;
    try { await api('/password', { id, token, password: $('#new').value }); await start(''); } catch (err) { say.textContent = err.message; b.disabled = false; }
  };
  return undefined;
}

let turn = 0, shown = null, lastPerson = '';
const personOf = (hash) => /^#p-([A-Za-z0-9_-]{1,160})$/.exec(hash)?.[1] || '';
/** The face in the list and the face on the page are one element to the eye. */
const nameFace = (root, key) => { const face = key && root.querySelector(`.person[href="#p-${key}"] .avatar`); if (face) face.style.viewTransitionName = 'person'; };
async function show() {
  const mine = turn += 1, hash = location.hash, setup = /^#set-([A-Za-z0-9]{3,40})-([A-Za-z0-9_-]{20,80})$/.exec(hash);
  if (session.user) header();
  if (setup) return setPassword(setup[1], setup[2]);
  if (!session.user) { shown = null; return signIn(hash); }
  const person = personOf(hash), admin = session.user.kind === 'admin', again = shown === hash;
  const page = document.createElement('div');
  if (shown === null) paint(main, html`<section class="hero">${arcs}<div class="wrap"><div class="skeleton line"></div><div class="skeleton tall"></div></div></section>`);
  main.classList.add('busy');
  try {
    let mount = () => {};
    if (!admin || person) {
      const { journey } = await api(admin ? `/admin/people/${encodeURIComponent(person)}` : '/journey');
      paint(page, journeyPage(journey, { admin }));
      mount = () => { mountJourney(page, journey); if (admin) mountRecords(page, journey, show); document.title = `${journey.name}, Anthroprime Journey`; };
    } else {
      await (hash === '#settings' ? settingsPage(page) : listPage(page));
      mount = () => { document.title = 'Anthroprime Journey'; };
    }
    if (mine !== turn) return undefined;
    const put = () => { main.replaceChildren(page); main.classList.remove('busy'); mount(); if (!again) scrollTo(0, 0); };
    if (again) { page.classList.add('still'); put(); }
    else {
      if (person) nameFace(main, person); else nameFace(page, lastPerson);
      shown = hash; lastPerson = person;
      await swap(put);
    }
  } catch (err) {
    if (mine !== turn) return undefined;
    main.classList.remove('busy');
    if (err.status === 401) { session.user = null; shown = null; header(); signIn(hash); toast('Please sign in again.'); return undefined; }
    shown = '';
    paint(main, html`<div class="wrap plainpage"><h1>${err.status === 404 ? 'Not found' : 'This page could not load'}</h1><p>${err.message}</p><div class="row"><button class="btn" id="retry">Try again</button>${admin ? html`<a class="btn plain" href="#">Everyone</a>` : ''}</div></div>`);
    $('#retry').onclick = show;
  }
  return undefined;
}
async function start(hash) {
  try { session = await api('/session'); }
  catch (err) { paint(main, html`<div class="wrap plainpage"><h1>The site is not available</h1><p>${err.message}</p></div>`); return; }
  if (hash !== undefined && hash !== location.hash) history.replaceState(null, '', hash || '/');
  header(); await show();
}
const stuck = () => $('#top').classList.toggle('stuck', scrollY > 12);
addEventListener('scroll', stuck, { passive: true });
addEventListener('hashchange', () => { if (location.hash !== '#main') show(); });
start();
