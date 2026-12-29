const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const part = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join('') : v === null || v === undefined || v === false ? '' : String(v).replace(/[&<>"']/g, (c) => ESC[c]));
/** Every value is escaped unless it was itself made by html`…`. */
export const html = (strings, ...values) => new Safe(strings.reduce((out, s, i) => out + s + (i < values.length ? part(values[i]) : ''), ''));
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const paint = (node, content) => { node.innerHTML = String(content); return node; };

export class ApiError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }
export async function api(path, body) {
  let response, data;
  try {
    response = await fetch(`/api${path}`, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', 'x-journey': '1' }, body: JSON.stringify(body) });
  } catch { throw new ApiError(0, 'You seem to be offline. Check your connection and try again.'); }
  try { data = await response.json(); } catch { throw new ApiError(response.status, 'The site sent an unreadable answer. Please try again.'); }
  if (!response.ok) throw new ApiError(response.status, data.error || 'Something went wrong. Please try again.', data.code);
  return data;
}
export const day = (v) => (v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const shortDay = (v) => new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const when = (v) => (v ? new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
export const ago = (v) => { const d = Math.floor((Date.now() - Date.parse(v)) / 864e5); return !v ? '' : d < 1 ? 'Today' : d === 1 ? 'Yesterday' : d < 60 ? `${d} days ago` : day(v); };
export const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${Math.abs(n)}` : '0');
export const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Swaps page content with a short cross-fade where the browser can, or at once. */
export function swap(change) {
  if (!document.startViewTransition || calm() || document.visibilityState !== 'visible') { change(); return Promise.resolve(); }
  const move = document.startViewTransition(change);
  move.ready.catch(() => {}); move.finished.catch(() => {});
  return move.updateCallbackDone;
}
/** Bars wait at zero until they are on screen, then fill once. */
export function fillOnView(root) {
  if (calm() || !('IntersectionObserver' in window)) return;
  const watch = new IntersectionObserver((seen) => { for (const e of seen) if (e.isIntersecting) { e.target.classList.remove('hold'); watch.unobserve(e.target); } }, { rootMargin: '0px 0px -6% 0px' });
  for (const node of $$('.skills li, .course, .learn', root)) { node.classList.add('hold'); watch.observe(node); }
}
let timer;
export function toast(message, bad = false) {
  const node = $('#toast'); node.textContent = message; node.className = bad ? 'show bad' : 'show';
  clearTimeout(timer); timer = setTimeout(() => { node.className = ''; }, 6000);
}
/** Runs a button's work once, shows its error beside it, and always gives the button back. */
export async function busy(button, work) {
  if (button.disabled) return undefined;
  const inside = [...button.childNodes]; button.disabled = true; button.textContent = 'Working…';
  try { return await work(); }
  catch (err) { toast(err.message, true); return undefined; }
  finally { button.disabled = false; button.replaceChildren(...inside); }
}
export const bar = (percent, name, tone = '') => html`<svg class="bar ${tone}" role="img" aria-label="${name}: ${percent}%"><rect width="100%" height="100%" rx="4"/><rect class="fill" width="${percent}%" height="100%" rx="4"/></svg>`;

const ICONS = {
  arrow: 'M5 12h14M13 6l6 6-6 6', back: 'M15 5l-7 7 7 7', search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14ZM20.5 20.5 16 16', plus: 'M12 5v14M5 12h14', check: 'M5 12.5l4.5 4.5L19 7.5',
  people: 'M9 4.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7ZM2.8 20c0-3.6 2.7-6 6.2-6s6.2 2.4 6.2 6M16 4.9a3.5 3.5 0 0 1 0 6.3M17.8 14.6c2.1.8 3.4 2.8 3.4 5.4', settings: 'M4 7h8.5M17.5 7H20M4 17h2.5M11.5 17H20M15 4.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM9 14.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z',
  out: 'M13 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h7M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5', alert: 'M12 4.2 21 19.8H3ZM12 10v4.2M12 16.9v.2', up: 'M4 16.5l5.5-5.5 4 4L20 8.5M14.5 8H20.5v6', down: 'M4 7.5l5.5 5.5 4-4L20 15.5M14.5 16H20.5v-6',
  book: 'M12 6.2C10 4.8 7.300 4.300 4 4.500v13.600c3.300-.2 6 .3 8 1.700 2-1.400 4.700-1.900 8-1.700V4.500c-3.300-.2-6 .3-8 1.700ZM12 6.200v13.600', test: 'M9 5H6.500v15h11V5H15M9 3.500h6v3H9ZM9 13.200l2.200 2.200 4-4.200', clock: 'M12 3.500a8.500 8.500 0 1 1 0 17 8.500 8.500 0 0 1 0-17ZM12 7.500V12l3 2',
  target: 'M12 3.500a8.500 8.500 0 1 1 0 17 8.500 8.500 0 0 1 0-17ZM12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z', link: 'M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1', copy: 'M9 8h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1ZM16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3',
  eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12ZM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z', shield: 'M12 3.500l7.500 3v5.300c0 4.400-3.200 7.300-7.500 8.700-4.300-1.400-7.500-4.300-7.500-8.700V6.500Z', flag: 'M6 21V4.500h11.500L15.300 9l2.200 4.500H6', key: 'M8 11a4 4 0 1 1 0 8 4 4 0 0 1 0-8ZM11 12.200 19 4.200M15.500 7.700l3 3', stage: 'M4 19h4v-4h4v-4h4V7h4',
};
export const icon = (name) => html`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
const initials = (name) => { const w = String(name).trim().split(/\s+/); return ((w[0]?.[0] || '') + (w.length > 1 ? w.at(-1)[0] : '')).toUpperCase(); };
/** The ring says how ready the person is; the same colour is always named beside it. */
export const TONE = { enterprise_ready: 'ready', development_needed: 'near', not_ready: 'far' };
export const avatar = (name, band = '', size = '') => html`<span class="avatar ${TONE[band] || ''} ${size}" aria-hidden="true">${initials(name)}</span>`;
export const chip = (text, tone = '', glyph = '') => html`<span class="chip ${tone}">${glyph ? icon(glyph) : ''}${text}</span>`;
export { initials };

/** The brand's arcs, as on ECOD and the LMS. */
export const arcs = html`<svg class="arcs" viewBox="0 0 1200 520" preserveAspectRatio="xMaxYMin slice" aria-hidden="true">${[150, 260, 370, 480].map((r) => html`<circle cx="1010" cy="60" r="${r}" vector-effect="non-scaling-stroke"/>`)}</svg>`;

/** Same artwork formula as the LMS, so one course has one cover in both places. */
export function cover(id, title) {
  const h = [...String(id)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  const prefix = title.split(' \u00b7 ')[0].trim();
  const code = prefix && prefix !== title && prefix.length <= 8 ? prefix : title.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || 'AP';
  return html`<span class="cover cover-${h % 6}" aria-hidden="true"><svg preserveAspectRatio="xMidYMid slice" viewBox="0 0 400 225">${[0, 1, 2, 3, 4].map((i) => html`<circle cx="${82 + (h % 13)}%" cy="${18 + (h % 21)}%" r="${40 + i * 34}"/>`)}<path d="M0 ${170 + (h % 30)}C120 ${130 + (h % 40)} 260 ${210 - (h % 50)} 400 ${150 + (h % 35)}L400 225 0 225Z"/></svg><b>${code}</b></span>`;
}
