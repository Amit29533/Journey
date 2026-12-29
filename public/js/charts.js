import { $, TONE, day, html, initials, paint, plural, shortDay } from './ui.js';

const time = (v) => Date.parse(v);
const testAt = (t) => t.submitted_at || t.scored_at;

/** Follows the pointer or keyboard focus with the text of the nearest [data-tip]. */
function tips(node, width) {
  const tip = $('.tip', node);
  const show = (e) => {
    const target = e.target.closest?.('[data-tip]');
    tip.hidden = !target; if (!target) return;
    tip.textContent = target.dataset.tip;
    const box = target.getBoundingClientRect(), own = node.getBoundingClientRect();
    tip.style.left = `${Math.min(Math.max(box.left + box.width / 2 - own.left - tip.offsetWidth / 2, 0), width - tip.offsetWidth)}px`;
    tip.style.top = `${Math.max(0, box.top - own.top - tip.offsetHeight - 6)}px`;
  };
  node.onpointermove = show; node.onfocusin = show;
  node.onpointerleave = () => { tip.hidden = true; }; node.onfocusout = node.onpointerleave;
}
function redraw(node, draw) {
  let width = 0, placed = false;
  const watch = new ResizeObserver(() => {
    // A page is prepared before it is shown, so only give up once it has been shown and removed.
    if (!node.isConnected) return placed ? watch.disconnect() : undefined;
    placed = true;
    if (node.clientWidth !== width) { width = node.clientWidth; draw(width); }
    return undefined;
  });
  watch.observe(node);
}

/**
 * The climb: test scores as one line, lessons finished per week beneath it on
 * the same time axis. Each keeps its own scale and its own label.
 */
export function mountClimb(node, { track, weeks }) {
  const tests = track?.scored || [];
  if (tests.length === 1 && track.bands.length) return mountScale(node, tests[0], track.bands);
  const now = Date.now();
  const starts = [...tests.map((t) => time(testAt(t))), ...weeks.map((w) => time(w.start))];
  const from = Math.min(...starts, now - 28 * 864e5), span = Math.max(now - from, 1);
  redraw(node, (w) => {
    const wide = w > 720, left = 30, limits = (track?.bands || []).filter((b) => b.min > 0).sort((a, b) => b.min - a.min);
    const right = wide && limits.length ? 168 : 26, inner = w - left - right;
    const x = (t) => left + ((t - from) / span) * inner;
    const top = 30, h = wide ? 210 : 170, y = (v) => top + (1 - v / 100) * h, base = top + h;
    const lt = base + 40, lh = 40, most = Math.max(3, ...weeks.map((k) => k.lessons)), bottom = weeks.length ? lt + lh : base;
    const pts = tests.map((t) => ({ t, x: x(time(testAt(t))), y: y(t.overall_pct) }));
    const line = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const slot = weeks.length ? (7 * 864e5 / span) * inner : 0, bw = Math.max(3, Math.min(18, slot - 3));
    const n = Math.max(2, Math.min(6, Math.floor(inner / 105)));
    const last = pts.at(-1);
    // On a narrow chart band names go on the side away from the latest score.
    const far = last && last.x < left + inner / 2;
    paint(node, html`<svg width="${w}" height="${bottom + 26}" role="img" aria-label="Test scores and lessons finished over time. The same figures are listed under Tests and Courses.">
      <defs><linearGradient id="wash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e3c999" stop-opacity=".30"/><stop offset="1" stop-color="#e3c999" stop-opacity="0"/></linearGradient></defs>
      ${limits.length ? html`<rect class="zone" x="${left}" y="${y(100)}" width="${inner}" height="${y(limits[0].min) - y(100)}"/>` : ''}
      ${[0, 50, 100].map((v) => html`<line class="grid" x1="${left}" x2="${w - right}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${left - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`)}
      ${limits.map((b) => html`<line class="limit" x1="${left}" x2="${w - right}" y1="${y(b.min)}" y2="${y(b.min)}"/><text class="tick" x="${wide ? w - right + 12 : far ? w - right - 4 : left + 6}" y="${wide ? y(b.min) + 4 : y(b.min) - 6}" text-anchor="${!wide && far ? 'end' : 'start'}">${b.label} ${b.min}+</text>`)}
      ${pts.length > 1 ? html`<polygon class="fade" fill="url(#wash)" points="${pts[0].x},${base} ${line} ${last.x},${base}"/><polyline class="climb" pathLength="1" points="${line}"/>` : ''}
      ${pts.map((p, i) => html`<g class="pop p${Math.min(i, 5)}"><circle class="node ${i === pts.length - 1 ? 'last' : ''}" cx="${p.x}" cy="${p.y}" r="${i === pts.length - 1 ? 8 : 5.5}"/>
        ${i === 0 || i === pts.length - 1 ? html`<text class="${i === pts.length - 1 ? 'big' : 'value'}" x="${Math.min(Math.max(p.x, left + 28), w - right - (i ? 12 : 0))}" y="${i === pts.length - 1 ? p.y - 18 : pts[1].y < p.y ? p.y + 25 : p.y - 15}" text-anchor="middle">${p.t.overall_pct}%</text>` : ''}
        </g><circle class="hit" cx="${p.x}" cy="${p.y}" r="20" tabindex="0" data-tip="${p.t.overall_pct}%, ${p.t.readiness_label || 'scored'}. ${day(testAt(p.t))}"/>`)}
      ${pts.length ? '' : html`<text class="none" x="${left + inner / 2}" y="${y(50) - 14}" text-anchor="middle">The first test score starts the line</text>`}
      ${weeks.length ? html`<text class="panel" x="${left}" y="${lt - 12}">Lessons finished each week</text><line class="grid" x1="${left}" x2="${w - right}" y1="${lt + lh}" y2="${lt + lh}"/>
        ${weeks.map((k) => { const bx = Math.max(left, Math.min(x(time(k.start) + 3.5 * 864e5), w - right) - bw / 2), hh = (k.lessons / most) * (lh - 4), r = Math.min(4, bw / 2, hh), b = lt + lh;
          return html`${k.lessons ? html`<path class="col" d="M${bx},${b}V${b - hh + r}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}V${b}Z"/>` : ''}<rect class="hit" x="${bx - (slot - bw) / 2}" y="${lt}" width="${Math.max(slot, bw)}" height="${lh}" data-tip="${plural(k.lessons, 'lesson')}, week of ${shortDay(k.start)}"/>`; })}` : ''}
      ${Array.from({ length: n }, (_, i) => html`<text class="tick" x="${left + (inner * i) / (n - 1)}" y="${bottom + 20}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${i === n - 1 ? 'Today' : shortDay(from + (span * i) / (n - 1))}</text>`)}
    </svg><div class="tip" hidden></div>`);
    tips(node, w);
  });
}

/** One score has no line to draw, so it is placed on the readiness scale instead. */
function mountScale(node, test, given) {
  const bands = [...given].sort((a, b) => a.min - b.min), score = test.overall_pct;
  const next = bands.find((b) => b.min > score), away = next && Math.round((next.min - score) * 10) / 10;
  redraw(node, (w) => {
    const x = (v) => (v / 100) * w, at = x(score), top = 74, words = w > 520;
    const said = next ? `${away} ${away === 1 ? 'point' : 'points'} to ${next.label}` : `Above the ${bands.at(-1).label} mark of ${bands.at(-1).min}`;
    const flip = at > w * 0.55;
    paint(node, html`<svg width="${w}" height="${top + (words ? 62 : 92)}" role="img" aria-label="${score}%, ${test.readiness_label || ''}. ${said}.">
      ${bands.map((b, i) => { const a = x(b.min) + (i ? 2 : 0), z = x(bands[i + 1]?.min ?? 100) - (i < bands.length - 1 ? 2 : 0), here = test.readiness_key === b.key;
        return html`<rect class="band ${TONE[b.key] || ''} ${here ? 'here' : ''}" x="${a}" y="${top}" width="${z - a}" height="16" rx="8"/>
          <text class="${here ? 'panel' : ''}" x="${i === bands.length - 1 ? w : a + 2}" y="${top + 40}" text-anchor="${i === bands.length - 1 ? 'end' : 'start'}">${words || here ? b.label : ''}</text><text x="${i === bands.length - 1 ? w : a + 2}" y="${top + 57}" text-anchor="${i === bands.length - 1 ? 'end' : 'start'}">${b.min}${i === bands.length - 1 ? '+' : ` to ${bands[i + 1].min}`}</text>`; })}
      <g class="slide"><line class="pin" x1="${at}" x2="${at}" y1="${top - 18}" y2="${top + 8}"/><circle class="node last" cx="${at}" cy="${top + 8}" r="11"/>
      <text class="huge" x="${at + (flip ? 14 : -14)}" y="${top - 28}" text-anchor="${flip ? 'end' : 'start'}">${score}%</text>
      <text class="said" x="0" y="${words ? top - 30 : top + 86}" text-anchor="${words && flip ? 'end' : 'start'}">${said}</text></g></svg>`);
    // The sentence starts where the number really ends, whatever its digits.
    if (words) { const box = $('.huge', node).getBBox(); $('.said', node).setAttribute('x', flip ? box.x - 18 : box.x + box.width + 18); }
  });
}

/** Everyone's latest score on one line, 0 to 100. Each person opens their journey. */
export function mountBoard(node, people) {
  redraw(node, (w) => {
    const faces = people.length <= Math.max(14, w / 26), r = faces ? 18 : 6, gap = faces ? 40 : 14, pad = 24, inner = w - pad * 2;
    const x = (v) => pad + (v / 100) * inner, lanes = [], placed = [];
    for (const p of [...people].sort((a, b) => a.score - b.score)) {
      let lane = 0; while (lanes[lane] !== undefined && x(p.score) - lanes[lane] < gap) lane += 1;
      lanes[lane] = x(p.score); placed.push({ p, lane });
    }
    const floor = 14 + lanes.length * gap, y = (lane) => floor - gap / 2 - lane * gap;
    paint(node, html`<svg width="${w}" height="${floor + 28}" role="group" aria-label="Latest score of ${plural(people.length, 'person').replace('persons', 'people')}">
      <line class="axis" x1="${pad}" x2="${w - pad}" y1="${floor}" y2="${floor}"/>
      ${[0, 25, 50, 75, 100].map((v) => html`<line class="axis" x1="${x(v)}" x2="${x(v)}" y1="${floor}" y2="${floor + 5}"/><text class="tick" x="${x(v)}" y="${floor + 21}" text-anchor="middle">${v}${v === 100 ? '%' : ''}</text>`)}
      ${placed.map(({ p, lane }, i) => html`<a href="#p-${p.key}" class="face p${Math.min(i, 11)} ${TONE[p.band_key] || ''}" aria-label="${p.name}, ${p.score}%, ${p.band}" data-tip="${p.name}, ${p.score}%, ${p.band}"><circle cx="${x(p.score)}" cy="${y(lane)}" r="${r}"/>${faces ? html`<text x="${x(p.score)}" y="${y(lane) + 5}" text-anchor="middle">${initials(p.name)}</text>` : ''}</a>`)}
    </svg><div class="tip" hidden></div>`);
    tips(node, w);
  });
}

/** Latest score as a bar, with the first score and the target marked on it. */
export function skillBar(s) {
  if (s.pct === null) return html`<svg class="skill" aria-hidden="true"><rect class="rail" y="6" width="100%" height="10" rx="5"/></svg>`;
  const moved = s.first_pct !== null && s.first_pct !== s.pct;
  const said = `${moved ? `First ${s.first_pct}%, latest` : 'Score'} ${s.pct}%${s.target_pct !== null ? `, target ${s.target_pct}%` : ''}`;
  return html`<svg class="skill ${s.gap > 0 ? 'below' : ''}" role="img" aria-label="${said}"><title>${said}</title><rect class="rail" y="6" width="100%" height="10" rx="5"/><rect class="fill" y="6" width="${Math.max(s.pct, 2)}%" height="10" rx="5"/>
    ${moved ? html`<circle class="first" cx="${s.first_pct}%" cy="11" r="3.5"/>` : ''}${s.target_pct !== null ? html`<rect class="goal" x="${s.target_pct}%" y="1" width="3" height="20" rx="1.5"/>` : ''}</svg>`;
}
