import { fail } from './errors.mjs';

/** Stages exactly as the ATS names them, in the order a person moves through them. */
export const ATS_PATH = ['Sourced', 'Contacted', 'Screening', 'Training', 'Interview', 'Offer', 'Hired'];
const SIDE = ['On hold', 'Rejected'];
const STAGES = new Map([...ATS_PATH, ...SIDE].map((s) => [s.toLowerCase(), s]));
export const ATS_ID = /^[A-Za-z]{2,20}\d{1,9}$/;
export const cleanEmail = (v) => { const e = String(v ?? '').trim().toLowerCase(); return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : ''; };

// The columns the site keeps. Anything else in the file (phone numbers, notes) is dropped here.
const COLUMNS = {
  id: ['id', 'ats id', 'candidate id', 'anthro id'], name: ['name', 'candidate', 'full name'], email: ['email', 'email address'],
  headline: ['headline', 'title', 'current title'], company: ['company', 'current company'],
  experience_years: ['experience years', 'experience', 'exp', 'exp (yrs)', 'exp yrs', 'total experience', 'total experience (years)'], location: ['location'],
  stage: ['stage', 'status', 'pipeline stage'], role: ['role', 'role considered for', 'target role', 'roles'],
  profile_score: ['profile score', 'score'], linkedin: ['linkedin', 'linkedin url'],
};
const label = (s) => String(s).replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[_-]+/g, ' ');

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head = [], ...body] = rows.filter((r) => r.some((c) => c.trim()));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

const text = (v, max) => String(Array.isArray(v) ? v.join(', ') : v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const number = (v) => { const n = parseFloat(v); return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null; };

/** Reads an ATS export (JSON or CSV) into clean rows plus a list of what was wrong. */
export function parseExport(raw) {
  if (typeof raw !== 'string' || !raw.trim()) fail(400, 'Choose the file exported from the ATS.');
  let source;
  if (/^\s*[[{]/.test(raw)) {
    try { source = JSON.parse(raw); } catch { fail(400, 'This JSON file is damaged. Export it from the ATS again.'); }
    source = Array.isArray(source) ? source : source.candidates;
  } else source = parseCsv(raw);
  if (!Array.isArray(source) || !source.length) fail(400, 'No candidates were found in this file.');
  if (source.length > 20_000) fail(400, 'This file has more than 20,000 candidates.');
  const rows = {}, problems = [];
  source.forEach((item, i) => {
    const byLabel = new Map(Object.entries(item && typeof item === 'object' ? item : {}).map(([k, v]) => [label(k), v]));
    const pick = (field) => { for (const name of COLUMNS[field]) if (byLabel.has(name)) return byLabel.get(name); return undefined; };
    const id = text(pick('id'), 40), name = text(pick('name'), 160);
    const where = `Row ${i + 1}`;
    if (!ATS_ID.test(id)) return problems.push(`${where}: no ATS ID such as Anthro0000`);
    if (!name) return problems.push(`${where} (${id}): no name`);
    if (rows[id.toLowerCase()]) return problems.push(`${where}: ${id} appears twice; the first one is kept`);
    const stageText = text(pick('stage'), 40);
    const stage = STAGES.get(stageText.toLowerCase()) || '';
    if (stageText && !stage) problems.push(`${where} (${id}): stage "${stageText}" is not known, so it is left blank`);
    const linkedin = text(pick('linkedin'), 300);
    rows[id.toLowerCase()] = {
      id, name, email: cleanEmail(pick('email')), headline: text(pick('headline'), 300), company: text(pick('company'), 160),
      experience_years: number(pick('experience_years')), location: text(pick('location'), 160), stage, role: text(pick('role'), 160),
      profile_score: number(pick('profile_score')), linkedin: /^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(linkedin) ? linkedin : '',
    };
  });
  return { rows, problems };
}

/**
 * Applies a list over the old one, remembering when each stage changed. A list
 * may hold just a few people or columns: whatever it leaves out is kept, unless
 * `remove` says this is the full list, which then replaces everything.
 */
export function mergeExport(old, rows, at, remove = false) {
  const next = remove ? {} : { ...old }, count = { added: 0, changed: 0, same: 0, missing: 0 };
  for (const [key, given] of Object.entries(rows)) {
    const before = old[key], row = { ...given };
    if (before && !remove) for (const field of Object.keys(row)) if (row[field] === '' || row[field] === null) row[field] = before[field] ?? row[field];
    const history = [...(before?.stage_history || [])];
    if (row.stage && row.stage !== before?.stage) history.push({ stage: row.stage, at, first: !before });
    next[key] = { ...row, stage_history: history.slice(-20) };
    const { stage_history: _, ...plain } = before || {};
    if (!before) count.added += 1;
    else if (JSON.stringify(plain) === JSON.stringify(row)) count.same += 1;
    else count.changed += 1;
  }
  count.missing = Object.keys(old).filter((k) => !rows[k]).length;
  return { next, count };
}
