// Requirements registry. One REQ-###.md per requirement is the source of truth; INDEX.md and
// DASHBOARD.md are generated from those files; audit.jsonl is an append-only, hash-chained log.
import { readdirSync, existsSync, openSync, closeSync, appendFileSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { escapeRe, readText, today, writeAtomic, writeText, withFileLock } from './fsutil.js';
import { SECRET_RE } from './layout.js';
import { projectsDirName } from './workspace.js';
import { writeXlsx, toCsv } from './table.js';
import { checkReport } from './reports.js';

export const STATUSES = ['New', 'Under Analysis', 'Approved', 'In Progress', 'Implemented', 'Tested', 'Completed', 'Deprecated'];
// Only an approval claim needs evidence (the user's yes); finishing work never does: missing proof is shown, not refused.
export const EVIDENCE_REQUIRED = new Set(['Approved']);
// Work far enough along that proof (evidence or a link) is worth showing when it is missing.
export const PROOF_DUE = new Set(['Implemented', 'Tested', 'Completed']);
export const CLOSED = new Set(['Completed', 'Deprecated']);
// Waiting for a go-ahead.
export const NOT_STARTED = new Set(['New', 'Under Analysis']);
export const RELATIONS = ['depends_on', 'enhances', 'modifies', 'conflicts_with', 'supersedes', 'blocks', 'related_to'];
export const IMPACT_RELATIONS = ['modifies', 'supersedes', 'conflicts_with'];
export const TRACE = ['branch', 'pr', 'commit', 'test', 'release'];
export const HOLDS = ['blocked', 'deferred'];
export const PRIORITIES = ['Must', 'Should', 'Could', "Won't"];
export const KINDS = ['feature', 'fix', 'improve', 'refactor', 'perf', 'cleanup'];
export const SECTIONS = ['Original request', 'Interpretation (AI)', 'Acceptance criteria'];
export const FIELDS = ['id', 'title', 'status', 'version', 'change_state', 'priority', 'kind', 'report', 'objects', 'client_visible', 'source', 'external_ref', 'external_url',
  'created', 'updated', 'evidence', 'hold', ...RELATIONS, ...TRACE, 'impact'];
const SETTABLE = new Set(['title', 'priority', 'kind', 'objects', 'client_visible', 'source', 'external_ref', 'external_url', ...RELATIONS]);
const AUDIT_KEYS = ['event_id', 'ts', 'req_id', 'type', 'field', 'old', 'new', 'reason', 'source', 'session', 'actor', 'prev_hash'];
const ID_RE = /^REQ-\d{3,}$/;
const FILE_RE = /^REQ-(\d{3,})\.md$/;

// Requirements, evidence and the audit log must never hold a credential.

export function assertNoSecret(text, label) {
  if (SECRET_RE.test(String(text ?? ''))) throw new Error(`refused: ${label} looks like it contains a credential or token; remove it (never store credentials)`);
}
export const hasSecret = (text) => SECRET_RE.test(String(text ?? ''));

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');
export const splitList = (v) => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

// ---------- projects ----------

// projects/<P>, in the case the folder has on disk (Projects/ on Linux is a different folder from projects/).
export const projectDir = (root, project) => join(root, projectsDirName(root), project);

export function listProjects(root) {
  const d = join(root, projectsDirName(root));
  if (!existsSync(d)) return [];
  return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('_')).map((e) => e.name).sort();
}

// Projects whose NOTES.md holds saved state (a non-empty ## State or ## Next step), newest first. Never throws.
export function savedStates(root) {
  const out = [];
  for (const p of listProjects(root)) {
    const f = join(projectDir(root, p), 'NOTES.md');
    try {
      const text = readText(f).replace(/\r\n/g, '\n');
      const body = (h) => (text.split(new RegExp(`^## ${h}[ \\t]*$`, 'm'))[1] ?? '').split(/^## /m)[0].trim();
      if (body('State') || body('Next step')) out.push({ project: p, savedMs: statSync(f).mtimeMs });
    } catch { /* no NOTES.md */ }
  }
  return out.sort((x, y) => y.savedMs - x.savedMs);
}

export function resolveProject(root, name) {
  const all = listProjects(root);
  if (name) {
    if (!all.includes(name)) throw new Error(`no such project: ${name} (projects: ${all.join(', ') || 'none'})`);
    return name;
  }
  if (all.length === 1) return all[0];
  if (!all.length) throw new Error('no project yet: run pbi new <name> first');
  throw new Error(`several projects: pass --project <name> (${all.join(', ')})`);
}

export const reqDir = (root, project) => join(projectDir(root, project), 'requirements');

// ---------- file format ----------

export function parseSections(body) {
  const t = String(body ?? '').replace(/\r\n/g, '\n');
  const pos = [];
  let from = 0;
  for (const h of [...SECTIONS, 'History']) {
    const m = t.slice(from).match(new RegExp(`^## ${escapeRe(h)}[ \\t]*$`, 'm'));
    if (!m) continue;
    const start = from + m.index;
    pos.push({ h, start, end: start + m[0].length });
    from = start + m[0].length;
  }
  const sections = {};
  pos.forEach((p, i) => { sections[p.h] = t.slice(p.end, pos[i + 1]?.start ?? t.length).replace(/^\n+/, '').replace(/\s+$/, ''); });
  return sections;
}

export function parseReq(text) {
  const t = String(text ?? '').replace(/\r\n/g, '\n');
  const m = t.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  if (m) for (const line of m[1].split('\n')) {
    const kv = line.match(/^([\w-]+):[ \t]?(.*)$/);
    if (kv) meta[kv[1]] = kv[2].trim();
  }
  const s = parseSections(m ? m[2] : t);
  const sections = Object.fromEntries(SECTIONS.map((k) => [k, s[k] ?? '']));
  return { meta, sections, history: s.History ?? '' };
}

export function renderReq({ meta, sections, history }) {
  const fm = FIELDS.map((k) => `${k}: ${meta[k] ?? ''}`.trimEnd());
  const sec = SECTIONS.map((k) => `## ${k}\n\n${(sections[k] ?? '').trim()}`.trimEnd()).join('\n\n');
  return `---\n${fm.join('\n')}\n---\n# ${meta.id}: ${meta.title}\n\n`
    + 'Project decisions and open items: [NOTES.md](../NOTES.md). INDEX.md and DASHBOARD.md are generated from these files.\n\n'
    + `${sec}\n\n## History\n\n${history.trim()}\n`;
}

function checkField(k, v) {
  v = String(v ?? '');
  if (/[\r\n]/.test(v)) throw new Error(`invalid ${k}: must be one line`);
  if (RELATIONS.includes(k)) for (const id of splitList(v)) if (!ID_RE.test(id)) throw new Error(`invalid ${k}: ${id} is not a REQ id`);
  if (k === 'status' && !STATUSES.includes(v)) throw new Error(`invalid status: ${v} (valid: ${STATUSES.join(', ')})`);
  if (k === 'hold' && v && !HOLDS.includes(v)) throw new Error(`invalid hold: ${v} (valid: ${HOLDS.join(', ')}, none)`);
  for (const [f, ok] of [['priority', PRIORITIES], ['kind', KINDS], ['client_visible', ['yes', 'no']]])
    if (k === f && v && !ok.includes(v)) throw new Error(`invalid ${f}: ${v} (valid: ${ok.join(', ')})`);
  assertNoSecret(v, k);
  return v.trim();
}

export function listReqs(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => FILE_RE.test(f))
    .sort((a, b) => Number(a.match(FILE_RE)[1]) - Number(b.match(FILE_RE)[1]))
    .map((file) => ({ file, ...parseReq(readText(join(dir, file))) }))
    .filter((r) => r.meta.id); // an empty file is an ID being allocated right now
}

function loadReq(dir, id) {
  if (!ID_RE.test(id ?? '')) throw new Error(`invalid id: ${id}`);
  const p = join(dir, `${id}.md`);
  const r = parseReq(readText(p));
  if (!r.meta.id) throw new Error(`no such requirement: ${id}`);
  return { path: p, ...r };
}

// Next free number, claimed with an exclusive create so parallel sessions never share an ID.
export function allocateId(dir, prefix = 'REQ') {
  mkdirSync(dir, { recursive: true });
  const re = new RegExp(`^${prefix}-(\\d+)\\.md$`);
  let n = Math.max(0, ...readdirSync(dir).map((f) => Number(f.match(re)?.[1] ?? 0))) + 1;
  for (;; n++) {
    const id = `${prefix}-${String(n).padStart(3, '0')}`;
    try { closeSync(openSync(join(dir, `${id}.md`), 'wx')); return id; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}

// ---------- requests, and the work done on them ----------

// Every record is a REQ file, but only what someone asked for is a request. Work logged after the fact (source: log) is
// part of a request (related_to, or for older logs the ids named in its title), additional (nobody asked for it), or
// internal (client_visible: no and not tied to a request with --for; an id in its title is not enough). Worked out when read, so older workspaces need no migration.
export function splitWork(all) {
  const requests = all.filter((r) => r.meta.source !== 'log');
  const ids = new Set(requests.map((r) => r.meta.id));
  const work = new Map(), additional = [], internal = [];
  for (const r of all) {
    if (r.meta.source !== 'log') continue;
    const named = splitList(r.meta.related_to);
    const parents = [...new Set(named.length ? named : r.meta.client_visible === 'no' ? [] : String(r.meta.title).match(/\bREQ-\d{3,}\b/g) ?? [])].filter((id) => ids.has(id));
    if (parents.length) for (const id of parents) work.set(id, [...(work.get(id) ?? []), r]);
    else (r.meta.client_visible === 'no' ? internal : additional).push(r);
  }
  return { requests, work, additional, internal };
}

// A change made after a yes needs a new one. A clarification of something nobody approved yet does not.
export const needsNewYes = (r) => r.meta.change_state !== 'approved' && /^### v\d+ \([^)]*, approved\), replaced by /m.test(r.history);

// ---------- audit log ----------

const auditPath = (dir) => join(dir, 'audit.jsonl');
export const readAuditLines = (dir) => readText(auditPath(dir)).split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l.trim());
export function readAudit(dir) {
  return readAuditLines(dir).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

// One lock per requirements folder, reentrant within this process: every read-modify-write and
// every audit append runs under it, so parallel sessions never lose an update or fork the chain.
const withLock = (dir, fn) => withFileLock(join(dir, '.audit.lock'), fn);
const locked = (fn) => (root, o) => withLock(reqDir(root, resolveProject(root, o.project)), () => fn(root, o));
export const withProjectLock = (root, project, fn) => withLock(reqDir(root, resolveProject(root, project)), fn);

const eventBody = (o) => Object.fromEntries(AUDIT_KEYS.map((k) => [k, o[k] == null ? '' : String(o[k])]));

export function appendEvent(dir, ev) {
  for (const k of ['old', 'new', 'reason', 'source']) assertNoSecret(ev[k], `audit ${k}`);
  return withLock(dir, () => {
    const lines = readAuditLines(dir);
    let prev = '';
    if (lines.length) { try { prev = JSON.parse(lines.at(-1)).hash ?? ''; } catch { prev = 'unreadable'; } }
    const body = eventBody({
      ...ev, event_id: `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`, ts: new Date().toISOString(), prev_hash: prev,
    });
    appendFileSync(auditPath(dir), JSON.stringify({ ...body, hash: sha256(JSON.stringify(body)) }) + '\n');
    return body.event_id;
  });
}

export function verifyAudit(dir) {
  const errors = [];
  let prev = '';
  readAuditLines(dir).forEach((line, i) => {
    let o;
    try { o = JSON.parse(line); } catch { errors.push(`audit.jsonl line ${i + 1}: not JSON`); prev = 'unreadable'; return; }
    const body = eventBody(o);
    if (body.prev_hash !== prev) errors.push(`audit.jsonl line ${i + 1}: chain broken (a line was edited, removed or reordered)`);
    if (o.hash !== sha256(JSON.stringify(body))) errors.push(`audit.jsonl line ${i + 1}: hash mismatch (line was edited)`);
    prev = o.hash ?? '';
  });
  return errors;
}

// ---------- operations ----------

const who = (o) => ({ session: o.session ?? process.env.PBI_SESSION ?? '', actor: o.actor ?? 'agent' });

function readDraft(o) {
  const out = {};
  if (o.draft) {
    const t = readText(o.draft);
    if (!t.trim()) throw new Error(`draft is empty or missing: ${o.draft}`);
    const s = parseSections(t);
    for (const k of SECTIONS) if (s[k] !== undefined) out[k] = s[k];
    if (!Object.keys(out).length) out['Original request'] = t.trim();
  }
  if (o.original !== undefined) out['Original request'] = o.original;
  if (o.interpretation !== undefined) out['Interpretation (AI)'] = o.interpretation;
  if (o.acceptance !== undefined) out['Acceptance criteria'] = o.acceptance;
  for (const [k, v] of Object.entries(out)) { out[k] = String(v).replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\s+$/, ''); assertNoSecret(out[k], k); }
  return out;
}

function checkSet(set = {}) {
  const out = {};
  for (const [k, v] of Object.entries(set)) {
    if (!SETTABLE.has(k)) throw new Error(`cannot set ${k} (settable: ${[...SETTABLE].join(', ')}; use pbi req status/link/hold for the rest)`);
    out[k] = checkField(k, v);
  }
  return out;
}

export function findByExternalRef(reqs, ref) {
  const r = String(ref ?? '').trim().toLowerCase();
  return r ? reqs.find((q) => (q.meta.external_ref ?? '').toLowerCase() === r) : undefined;
}

export const addReq = locked(function addReq(root, o) {
  const project = resolveProject(root, o.project);
  const dir = reqDir(root, project);
  const text = readDraft(o);
  const set = checkSet({ ...(o.set ?? {}), ...(o.title !== undefined ? { title: o.title } : {}),
    ...(o.external_ref ? { external_ref: o.external_ref } : {}), ...(o.external_url ? { external_url: o.external_url } : {}) });
  if (!set.title) throw new Error('title is required (--title)');
  if (!text['Original request']) throw new Error("the user's original words are required (-- <text> or --draft <file>)");
  const source = checkField('source', o.source ?? 'chat') || 'chat';
  const report = checkReport(root, project, checkField('report', o.report ?? ''));
  const kind = checkField('kind', o.kind ?? '');
  if (set.objects && set.client_visible === undefined) set.client_visible = clientVisible(set.objects);
  if (o.approved && !o.evidence) throw new Error('refused: --approved needs --evidence (the user\'s explicit approval)');
  const evidence = o.evidence ? checkField('evidence', o.evidence) : '';
  // An import has checked every reference already (noRefresh: it also rebuilds the views once, at the end).
  const dup = set.external_ref && !o.noRefresh ? findByExternalRef(listReqs(dir), set.external_ref) : undefined;
  if (dup) throw new Error(`duplicate: ${dup.meta.id} already has external_ref ${set.external_ref} (use pbi req change ${dup.meta.id})`);
  const id = allocateId(dir);
  const state = o.approved ? 'approved' : 'proposed';
  const date = today();
  const meta = { ...set, id, status: 'New', version: '1', change_state: state, kind, report, source, created: date, updated: date, evidence };
  const history = `### v1 (${date}, ${state})\n\n- created from ${source}${evidence ? ` (evidence: ${evidence})` : ''}`;
  writeAtomic(join(dir, `${id}.md`), renderReq({ meta, sections: text, history }));
  appendEvent(dir, { req_id: id, type: 'create', field: '', old: '', new: set.title, reason: o.reason ?? '', source, ...who(o) });
  if (o.approved) appendEvent(dir, { req_id: id, type: 'approve', field: 'change_state', old: 'proposed', new: 'approved', reason: `evidence: ${evidence}`, source, ...who(o) });
  const impactFor = IMPACT_RELATIONS.filter((k) => set[k]);
  const impact = impactFor.length ? createImpact(root, { ...o, project, id, noRefresh: true }).id : '';
  if (!o.noRefresh) refreshViews(root, project);
  return { id, project, file: join(projectsDirName(root), project, 'requirements', `${id}.md`), impact };
});

export const changeReq = locked(function changeReq(root, o) {
  const project = resolveProject(root, o.project);
  const dir = reqDir(root, project);
  const r = loadReq(dir, o.id);
  if (!o.reason?.trim()) throw new Error('a change needs --reason');
  assertNoSecret(o.reason, 'reason');
  const text = readDraft(o);
  const set = checkSet(o.set);
  if (o.approved && !o.evidence) throw new Error('refused: --approved needs --evidence (the user\'s explicit approval)');
  const evidence = o.evidence ? checkField('evidence', o.evidence) : '';
  if (set.external_ref) {
    const other = findByExternalRef(listReqs(dir), set.external_ref);
    if (other && other.meta.id !== r.meta.id) throw new Error(`duplicate: ${other.meta.id} already has external_ref ${set.external_ref}`);
  }
  const secChanged = SECTIONS.filter((k) => text[k] !== undefined && text[k] !== r.sections[k]);
  const fieldChanged = Object.keys(set).filter((k) => set[k] !== (r.meta[k] ?? ''));
  if (!secChanged.length && !fieldChanged.length) throw new Error(`no change: ${r.meta.id} already says that`);
  const oldV = Number(r.meta.version) || 1;
  const newV = oldV + 1;
  const state = o.approved ? 'approved' : 'proposed';
  const date = today();
  const entry = [`### v${oldV} (${r.meta.updated || r.meta.created}, ${r.meta.change_state || 'proposed'}), replaced by v${newV} on ${date} (${state}): ${o.reason.trim()}`];
  for (const k of fieldChanged) entry.push(`- ${k}: ${r.meta[k] || '(empty)'} → ${set[k] || '(empty)'}`);
  for (const k of secChanged) entry.push(`#### ${k} (v${oldV})\n\n${r.sections[k] || '(empty)'}`);
  const meta = { ...r.meta, ...set, version: String(newV), change_state: state, updated: date, ...(evidence ? { evidence } : {}) };
  const sections = { ...r.sections, ...text };
  writeAtomic(r.path, renderReq({ meta, sections, history: `${r.history}\n\n${entry.join('\n\n')}` }));
  const base = { req_id: r.meta.id, reason: o.reason.trim(), source: o.source ?? 'chat', ...who(o) };
  appendEvent(dir, { ...base, type: 'version', field: 'version', old: String(oldV), new: String(newV) });
  for (const k of fieldChanged) appendEvent(dir, { ...base, type: 'change', field: k, old: r.meta[k] ?? '', new: set[k] });
  for (const k of secChanged) appendEvent(dir, { ...base, type: 'change', field: k, old: r.sections[k], new: text[k] });
  if (o.approved) appendEvent(dir, { ...base, type: 'approve', field: 'change_state', old: 'proposed', new: 'approved', reason: `evidence: ${evidence}` });
  // A change that touches an existing REQ through modifies/supersedes/conflicts_with gets an impact analysis.
  const impactFor = IMPACT_RELATIONS.filter((k) => fieldChanged.includes(k) && set[k]);
  const impact = impactFor.length ? createImpact(root, { ...o, project, id: r.meta.id, noRefresh: true }).id : '';
  if (!o.noRefresh) refreshViews(root, project);
  return { id: r.meta.id, project, version: newV, changed: [...fieldChanged, ...secChanged], impactFor, impact };
});

// Workflow updates (status, approval, hold, links) add a History line and an audit event, no new version.
function updateMeta(root, o, type, field, value, line, reason) {
  const project = resolveProject(root, o.project);
  const dir = reqDir(root, project);
  const r = loadReq(dir, o.id);
  const old = r.meta[field] ?? '';
  if (old === value && field !== 'change_state') throw new Error(`no change: ${field} is already ${value || '(empty)'}`);
  const meta = { ...r.meta, [field]: value, updated: today(), ...(o.extraMeta ?? {}) };
  writeAtomic(r.path, renderReq({ meta, sections: r.sections, history: `${r.history}\n- ${today()}: ${line}` }));
  appendEvent(dir, { req_id: r.meta.id, type, field, old, new: value, reason, source: o.source ?? 'chat', ...who(o) });
  if (!o.noRefresh) refreshViews(root, project);
  return { id: r.meta.id, project, old, new: value };
}

export const setStatus = locked(function setStatus(root, o) {
  const status = checkField('status', o.status);
  const evidence = o.evidence ? checkField('evidence', o.evidence) : '';
  if (EVIDENCE_REQUIRED.has(status) && !evidence)
    throw new Error(`refused: status ${status} needs --evidence (commit, PR, test result or the user's explicit approval); never invent status`);
  if (o.reason) assertNoSecret(o.reason, 'reason');
  const why = [o.reason, evidence && `evidence: ${evidence}`].filter(Boolean).join('; ');
  // An Approved status is a yes to the current version.
  return updateMeta(root, { ...o, extraMeta: { ...(evidence ? { evidence } : {}), ...(status === 'Approved' ? { change_state: 'approved' } : {}) } }, 'status', 'status', status,
    `status → ${status}${evidence ? ` (evidence: ${evidence})` : ''}${o.reason ? `: ${o.reason}` : ''}`, why);
});

export const approveReq = locked(function approveReq(root, o) {
  if (!o.evidence) throw new Error('refused: approve needs --evidence (the user\'s explicit approval)');
  const evidence = checkField('evidence', o.evidence);
  const r = updateMeta(root, { ...o, extraMeta: { evidence } }, 'approve', 'change_state', 'approved',
    `current version approved (evidence: ${evidence})`, `evidence: ${evidence}`);
  // Work that was only waiting for this yes moves on; work already further along keeps its status.
  const { status } = loadReq(reqDir(root, r.project), r.id).meta;
  if (NOT_STARTED.has(status)) updateMeta(root, o, 'status', 'status', 'Approved', 'status → Approved', `evidence: ${evidence}`);
  return r;
});

export const setHold = locked(function setHold(root, o) {
  const hold = o.hold === 'none' ? '' : checkField('hold', o.hold);
  if (o.reason) assertNoSecret(o.reason, 'reason');
  return updateMeta(root, o, 'hold', 'hold', hold, `hold → ${hold || 'none'}${o.reason ? `: ${o.reason}` : ''}`, o.reason ?? '');
});

export const linkReq = locked(function linkReq(root, o) {
  const entries = Object.entries(o.links ?? {}).filter(([, v]) => v);
  if (!entries.length) throw new Error(`nothing to link (use ${TRACE.map((k) => `--${k}`).join(', ')})`);
  let res;
  for (const [k, v] of entries) {
    if (!TRACE.includes(k)) throw new Error(`unknown link type: ${k}`);
    const project = resolveProject(root, o.project);
    const cur = loadReq(reqDir(root, project), o.id).meta[k] ?? '';
    const val = splitList(`${cur},${checkField(k, v)}`).filter((x, i, a) => a.indexOf(x) === i).join(', ');
    if (val === cur) continue;
    res = updateMeta(root, { ...o, noRefresh: true }, 'link', k, val, `linked ${k}: ${v}`, '');
  }
  if (!res) throw new Error('no change: already linked');
  refreshViews(root, res.project);
  return res;
});

// Proof in words ("numbers checked against finance, 12 Dec"), next to the links. Adds to what is there.
export const addEvidence = locked(function addEvidence(root, o) {
  const evidence = checkField('evidence', o.evidence);
  if (!evidence) throw new Error('evidence is empty');
  const cur = loadReq(reqDir(root, resolveProject(root, o.project)), o.id).meta.evidence;
  return updateMeta(root, o, 'link', 'evidence', cur && cur !== evidence ? `${cur}; ${evidence}` : evidence, `evidence added: ${evidence}`, '');
});

// Which report a request is about. Only a label: the approval, the version and the date it was last worked on stay.
export const setReport = locked(function setReport(root, o) {
  const project = resolveProject(root, o.project);
  const report = o.report === 'none' ? '' : checkReport(root, project, checkField('report', o.report));
  const { updated } = loadReq(reqDir(root, project), o.id).meta;
  return updateMeta(root, { ...o, extraMeta: { updated } }, 'link', 'report', report, `report → ${report || 'none'}`, '');
});

// ---------- impact analysis ----------

export const impactDir = (root, project) => join(reqDir(root, project), 'impact');
const IMPACT_RE = /^IMPACT-(\d{3,})\.md$/;

export function listImpacts(root, project) {
  const d = impactDir(root, project);
  if (!existsSync(d)) return [];
  return readdirSync(d).filter((f) => IMPACT_RE.test(f)).sort()
    .map((file) => { const r = parseReq(readText(join(d, file))); return { file, meta: r.meta, text: readText(join(d, file)) }; })
    .filter((x) => x.meta.id);
}

// Affected = the REQs this one modifies/supersedes/conflicts with, plus every REQ that points at those or at this one.
export function affectedReqs(reqs, id) {
  const me = reqs.find((r) => r.meta.id === id);
  const targets = new Set(IMPACT_RELATIONS.flatMap((k) => splitList(me?.meta[k])));
  const out = new Map([...targets].map((t) => [t, `target (${IMPACT_RELATIONS.filter((k) => splitList(me.meta[k]).includes(t)).join(', ')})`]));
  for (const r of reqs) {
    if (r.meta.id === id || out.has(r.meta.id)) continue;
    const hits = RELATIONS.filter((k) => splitList(r.meta[k]).some((x) => x === id || targets.has(x)));
    if (hits.length) out.set(r.meta.id, `points at it (${hits.map((k) => `${k} ${splitList(r.meta[k]).filter((x) => x === id || targets.has(x)).join(', ')}`).join('; ')})`);
  }
  return [...out].map(([rid, why]) => ({ id: rid, why, title: reqs.find((r) => r.meta.id === rid)?.meta.title ?? '(no such requirement)' }));
}

function renderImpact(m, body) {
  const fm = ['id', 'req', 'req_version', 'created', 'decision_state', 'decided', 'objects'].map((k) => `${k}: ${m[k] ?? ''}`.trimEnd());
  return `---\n${fm.join('\n')}\n---\n${body.trim()}\n`;
}

export const createImpact = locked(function createImpact(root, o) {
  const project = resolveProject(root, o.project);
  const dir = reqDir(root, project);
  const r = loadReq(dir, o.id);
  const objects = o.objects ? checkField('objects', o.objects) : '';
  const id = allocateId(impactDir(root, project), 'IMPACT');
  const affected = affectedReqs(listReqs(dir), r.meta.id);
  const meta = { id, req: r.meta.id, req_version: r.meta.version, created: today(), decision_state: 'pending', decided: '', objects };
  const body = [`# ${id}: impact of ${r.meta.id} v${r.meta.version} (${r.meta.title})`, '',
    'Generated by pbi req when a change modifies, supersedes or conflicts with an existing requirement. It never approves the change.', '',
    `## Change`, '', `${r.meta.id}: ${relationText(r.meta) || '(no relations)'}`, '',
    '## Affected requirements', '', ...(affected.length ? affected.map((a) => `- ${a.id} ${a.title}: ${a.why}`) : ['- none found']), '',
    '## Affected model and report objects', '', objects ? splitList(objects).map((x) => `- ${x}`).join('\n') : '- none named yet (ask the user; add with pbi req impact <id> --objects "...")', '',
    '## Decision', '', 'pending: the user decides (pbi req impact <id> --decision "...")'].join('\n');
  writeAtomic(join(impactDir(root, project), `${id}.md`), renderImpact(meta, body));
  appendEvent(dir, { req_id: r.meta.id, type: 'impact', field: 'impact', old: '', new: id, reason: `affected: ${affected.map((a) => a.id).join(', ') || 'none'}`, source: o.source ?? 'chat', ...who(o) });
  const cur = splitList(r.meta.impact);
  writeAtomic(r.path, renderReq({ meta: { ...r.meta, impact: [...cur, id].join(', ') }, sections: r.sections, history: `${r.history}\n- ${today()}: impact analysis ${id} created` }));
  if (!o.noRefresh) refreshViews(root, project);
  return { id, project, affected };
});

export const updateImpact = locked(function updateImpact(root, o) {
  const project = resolveProject(root, o.project);
  const dir = reqDir(root, project);
  if (!/^IMPACT-\d{3,}$/.test(o.impact ?? '')) throw new Error(`invalid impact id: ${o.impact}`);
  const p = join(impactDir(root, project), `${o.impact}.md`);
  const t = readText(p).replace(/\r\n/g, '\n');
  const { meta } = parseReq(t);
  if (!meta.id) throw new Error(`no such impact analysis: ${o.impact}`);
  if (!o.objects && !o.decision) throw new Error('nothing to update (use --objects and/or --decision)');
  let body = t.replace(/^---\n[\s\S]*?\n---\n/, '');
  const m = { ...meta };
  if (o.objects) {
    m.objects = splitList(`${meta.objects},${checkField('objects', o.objects)}`).filter((x, i, a) => a.indexOf(x) === i).join(', ');
    body = body.replace(/(## Affected model and report objects\n\n)[\s\S]*?(\n\n## Decision)/, (_, head, tail) => `${head}${splitList(m.objects).map((x) => `- ${x}`).join('\n')}${tail}`);
    appendEvent(dir, { req_id: meta.req, type: 'impact', field: 'objects', old: meta.objects, new: m.objects, reason: o.impact, source: o.source ?? 'chat', ...who(o) });
  }
  if (o.decision) {
    const d = checkField('decision', o.decision);
    m.decision_state = 'decided';
    m.decided = today();
    body = body.replace(/(## Decision\n\n)[\s\S]*$/, (_, head) => `${head}${today()}: ${d}\n\nThis records the decision only. The change stays ${'`proposed`'} until pbi req approve.`);
    appendEvent(dir, { req_id: meta.req, type: 'impact', field: 'decision', old: meta.decision_state, new: d, reason: o.impact, source: o.source ?? 'chat', ...who(o) });
  }
  writeAtomic(p, renderImpact(m, body));
  refreshViews(root, project);
  return { id: o.impact, project };
});

// ---------- generated views and summaries ----------

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|');
const GEN = (cmd) => `GENERATED by \`${cmd}\` from REQ-*.md. Do not edit and never read it back as the truth: the REQ files are.`;

export function relationText(meta) {
  return RELATIONS.filter((k) => meta[k]).map((k) => `${k} ${meta[k]}`).join('; ');
}

export function buildIndex(root, project) {
  const dir = reqDir(root, project);
  const { requests: reqs, work, additional, internal } = splitWork(listReqs(dir));
  const open = reqs.filter((r) => !CLOSED.has(r.meta.status)).length;
  const lines = [`# Requirements index: ${project}`, '', GEN('pbi req index'), '', `${reqs.length} requirements · ${open} open`, ''];
  if (reqs.length) {
    lines.push('| ID | Title | Status | v | Change | Relations | External |', '|---|---|---|---|---|---|---|');
    for (const { meta: m, file } of reqs)
      lines.push(`| [${m.id}](${file}) | ${cell(m.title)} | ${cell(m.status)}${m.hold ? ` (${m.hold})` : ''} | ${cell(m.version)} | ${cell(m.change_state)} | ${cell(relationText(m))} | ${cell(m.external_ref)} |`);
  }
  const logged = (title, rows) => { if (rows.length) lines.push('', `## ${title}`, '', ...rows); };
  const entry = ({ meta: m, file }, extra = '') => `- [${m.id}](${file}) ${m.title}${extra}`;
  const parents = new Map();
  for (const [id, rs] of work) for (const r of rs) parents.set(r, [...(parents.get(r) ?? []), id]);
  logged('Work on requirements', [...parents].map(([r, ids]) => entry(r, ` (for ${ids.join(', ')})`)));
  logged('Additional Works', additional.map((r) => entry(r)));
  logged('Internal (not on the board)', internal.map((r) => entry(r)));
  const text = lines.join('\n') + '\n';
  writeText(join(dir, 'INDEX.md'), text);
  return text;
}

// Every write regenerates the views, so they never drift from the REQ files.
export function refreshViews(root, project) {
  buildIndex(root, project);
  buildDashboard(root, project);
}

const daysAgo = (date, n) => { const d = new Date(`${date}T00:00:00`); return !Number.isNaN(d.getTime()) && Date.now() - d.getTime() <= n * 86400000; };

export function dashboardData(root, project) {
  const dir = reqDir(root, project);
  const all = listReqs(dir);
  const { requests: reqs, work, additional, internal } = splitWork(all);
  const byId = new Map(all.map((r) => [r.meta.id, r]));
  const open = reqs.filter((r) => !CLOSED.has(r.meta.status));
  const impacts = listImpacts(root, project);
  const decided = new Set(impacts.filter((i) => i.meta.decision_state === 'decided').map((i) => i.meta.req));
  // A dependency that was dropped (Deprecated) no longer holds anything up.
  const unmet = (r) => splitList(r.meta.depends_on).filter((id) => !CLOSED.has(byId.get(id)?.meta.status));
  const inboxDir = join(dir, 'inbox');
  const lastImport = readAudit(dir).filter((e) => e.type === 'import').at(-1);
  return {
    reqs, work, additional, internal,
    counts: STATUSES.map((s) => [s, reqs.filter((r) => r.meta.status === s).length]),
    todo: open.filter((r) => NOT_STARTED.has(r.meta.status) && !needsNewYes(r)),
    awaiting: open.filter(needsNewYes),
    // Built: someone has to look at it, publish it or close it.
    check: open.filter((r) => ['Implemented', 'Tested'].includes(r.meta.status)),
    inProgress: reqs.filter((r) => r.meta.status === 'In Progress'),
    completed: reqs.filter((r) => r.meta.status === 'Completed'),
    blocked: open.filter((r) => r.meta.hold === 'blocked' || unmet(r).length).map((r) => ({ r, why: [r.meta.hold === 'blocked' && 'hold: blocked', unmet(r).length && `waits on ${unmet(r).join(', ')}`].filter(Boolean).join('; ') })),
    deferred: open.filter((r) => r.meta.hold === 'deferred'),
    recent: [...reqs].filter((r) => daysAgo(r.meta.updated, 14)).sort((a, b) => (b.meta.updated ?? '').localeCompare(a.meta.updated ?? '')).slice(0, 10),
    conflicts: open.filter((r) => r.meta.conflicts_with && !decided.has(r.meta.id)),
    pendingImpact: [
      ...impacts.filter((i) => i.meta.decision_state !== 'decided').map((i) => `${i.meta.id} for ${i.meta.req}: decision pending`),
      ...open.filter((r) => IMPACT_RELATIONS.some((k) => r.meta[k]) && !r.meta.impact).map((r) => `${r.meta.id}: no impact analysis yet`),
    ],
    noAcceptance: open.filter((r) => !r.sections['Acceptance criteria']),
    noEvidence: reqs.filter((r) => (PROOF_DUE.has(r.meta.status) && !r.meta.evidence) || (r.meta.status === 'Completed' && !TRACE.some((k) => r.meta[k]))),
    inbox: existsSync(inboxDir) ? readdirSync(inboxDir).filter((f) => !f.startsWith('.')).sort() : [],
    lastImport: lastImport ? `${lastImport.ts}: ${lastImport.old} (${lastImport.reason.replace(/^sha256 \w+; /, '')})` : 'never',
  };
}

export function buildDashboard(root, project) {
  const d = dashboardData(root, project);
  const item = (r, extra = '') => `- ${r.meta.id} ${r.meta.title} (${r.meta.status}${extra})`;
  const list = (rows) => (rows.length ? rows : ['- none']);
  const lines = [`# Requirements dashboard: ${project}`, '', GEN('pbi req index'), '',
    '## Counts by status', '', '| Status | Count |', '|---|---|', ...d.counts.map(([s, n]) => `| ${s} | ${n} |`), `| **Total** | ${d.reqs.length} |`, '',
    '## Changed after approval: needs a new yes', '', ...list(d.awaiting.map((r) => item(r, `, v${r.meta.version}`))), '',
    '## To check or publish', '', ...list(d.check.map((r) => item(r))), '',
    '## To do', '', ...list(d.todo.map((r) => item(r))), '',
    '## In progress', '', ...list(d.inProgress.map((r) => item(r))), '',
    '## Completed', '', ...list(d.completed.map((r) => item(r, r.meta.pr || r.meta.commit ? `, ${r.meta.pr || r.meta.commit}` : ''))), '',
    '## Additional Works', '', ...list(d.additional.map((r) => item(r))), '',
    '## Blocked', '', ...list(d.blocked.map(({ r, why }) => item(r, `, ${why}`))), '',
    '## Deferred', '', ...list(d.deferred.map((r) => item(r))), '',
    '## Recently changed (14 days)', '', ...list(d.recent.map((r) => item(r, `, ${r.meta.updated}, v${r.meta.version}`))), '',
    '## Unresolved conflicts', '', ...list(d.conflicts.map((r) => item(r, `, conflicts with ${r.meta.conflicts_with}`))), '',
    '## Pending impact analysis', '', ...list(d.pendingImpact.map((s) => `- ${s}`)), '',
    '## Missing acceptance criteria', '', ...list(d.noAcceptance.map((r) => item(r))), '',
    '## Missing evidence or links', '', ...list(d.noEvidence.map((r) => item(r, r.meta.evidence ? ', no link' : ', no evidence'))), '',
    '## Inbox not processed', '', ...list(d.inbox.map((f) => `- inbox/${f}`)), '',
    '## Last import', '', d.lastImport];
  const text = lines.join('\n') + '\n';
  writeText(join(reqDir(root, project), 'DASHBOARD.md'), text);
  return text;
}

export const EXPORT_COLUMNS = ['id', 'title', 'status', 'version', 'change_state', 'priority', 'kind', 'report', 'objects', 'client_visible', 'hold', 'source', 'external_ref', 'external_url',
  'created', 'updated', 'evidence', ...RELATIONS, ...TRACE, 'impact', 'type'];

// Report only: generated from the REQ files, never imported back.
export function exportReqs(root, project, format = 'xlsx') {
  project = resolveProject(root, project);
  const all = listReqs(reqDir(root, project));
  const { additional, internal } = splitWork(all);
  const type = (r) => (r.meta.source !== 'log' ? 'Requirement' : additional.includes(r) ? 'Additional Works' : 'Work on a requirement');
  // Internal work stays out: an export is made to be passed on.
  const rows = [[...EXPORT_COLUMNS, 'original_request', 'acceptance_criteria'],
    ...all.filter((r) => !internal.includes(r)).map((r) => [...EXPORT_COLUMNS.map((k) => (k === 'type' ? type(r) : r.meta[k] ?? '')), r.sections['Original request'], r.sections['Acceptance criteria']])];
  const rel = join(projectsDirName(root), project, 'requirements', 'export', `requirements.${format}`);
  const out = join(root, rel);
  if (format === 'xlsx') { mkdirSync(join(out, '..'), { recursive: true }); writeFileSync(out, writeXlsx(rows)); }
  else if (format === 'csv') writeText(out, toCsv(rows));
  else throw new Error(`unknown export format: ${format} (xlsx or csv)`);
  return { file: rel, rows: rows.length - 1 };
}

export function reqSummary(root) {
  let total = 0, open = 0;
  for (const p of listProjects(root)) for (const r of splitWork(listReqs(reqDir(root, p))).requests) { total++; if (!CLOSED.has(r.meta.status)) open++; }
  return { total, open };
}

// A change a client could see: a column, measure (Table[Name]), relationship, role, page or visual.
// shortcut: name-pattern heuristic, upgrade when report lineage exists.
export const clientVisible = (objects) => (/\[|\b(measure|relationship|role|rls|page|visual|slicer|filter|kpi)s?\b/i.test(objects ?? '') ? 'yes' : '');

// One-shot log of work already done (a fix, a refactor, an improvement): no approval step, straight to Completed.
export function logReq(root, o) {
  if (!o.title?.trim()) throw new Error('a logged change needs a title: pbi req log "<what you changed>"');
  const forIds = splitList(o.for);
  return withProjectLock(root, o.project, () => {
    const dir = reqDir(root, resolveProject(root, o.project));
    const known = new Set(splitWork(listReqs(dir)).requests.map((r) => r.meta.id));
    for (const id of forIds) if (!known.has(id)) throw new Error(`no such requirement: ${id} (--for takes the REQ id of what was asked)`);
    // source marks a log: it is what keeps it apart from requests.
    const r = addReq(root, { ...o, kind: o.kind || 'improve', original: o.original || o.title,
      set: { ...(o.objects ? { objects: o.objects } : {}), ...(forIds.length ? { related_to: forIds.join(', ') } : {}), ...(o.set ?? {}) }, source: 'log' });
    setStatus(root, { ...o, project: r.project, id: r.id, status: 'Completed', reason: o.reason ?? 'logged after the fact', source: 'log' });
    const s = splitWork(listReqs(dir)), is = (x) => x.meta.id === r.id;
    const parents = [...s.work].filter(([, w]) => w.some(is)).map(([id]) => id);
    return { ...r, kind: o.kind || 'improve', parents, type: parents.length ? 'part' : s.internal.some(is) ? 'internal' : 'additional' };
  });
}

// Does the client see it? The record says so, or work done on it does.
export const seenByClient = (r, work) => r.meta.client_visible === 'yes' || (work.get(r.meta.id) ?? []).some((w) => w.meta.client_visible === 'yes');

// Counts for the band and the board header. Chain OK = every project's audit.jsonl verifies.
export function boardSummary(root) {
  const s = { total: 0, open: 0, todo: 0, awaiting: 0, check: 0, blocked: 0, missingEvidence: 0, doneWeek: 0, additionalWeek: 0, clientVisibleWeek: 0, chainOk: true };
  for (const p of listProjects(root)) {
    const d = dashboardData(root, p);
    const week = d.completed.filter((r) => daysAgo(r.meta.updated, 7));
    const extra = d.additional.filter((r) => daysAgo(r.meta.updated, 7));
    s.total += d.reqs.length;
    s.todo += d.todo.length;
    s.check += d.check.length;
    s.additionalWeek += extra.length;
    s.open += d.reqs.filter((r) => !CLOSED.has(r.meta.status)).length;
    s.awaiting += d.awaiting.length;
    s.blocked += d.blocked.length;
    s.missingEvidence += d.noEvidence.length;
    s.doneWeek += week.length;
    s.clientVisibleWeek += [...week, ...extra].filter((r) => seenByClient(r, d.work)).length;
    if (verifyAudit(reqDir(root, p)).length) s.chainOk = false;
  }
  return s;
}

// ---------- capture reminders (hooks) ----------

// Best-effort heuristic: a user line that reads like a requirement or a change. It can be wrong both ways.
const STRONG = /\bas an? [\w -]{2,40},? i (want|need)\b|\bacceptance criteria\b|\buser story\b|\bwork item\b/i;
const MEDIUM = /\b(must|should|needs? to|has to|have to|required|requirement|i want|we want|i need|we need|(client|customer|business|user|stakeholder|manager|finance|team)s?( \w+){0,2} (wants?|asked|needs?|requested|would like|expects?)|instead of|change (it|this|that|the [\w ]{1,30}) to|add (a|an|the) [\w ]{2,30}(column|measure|page|visual|filter|slicer|kpi|report|table|field))\b/i;
const NOT_REQ = /^\s*(\/|<|please (run|commit|push|show|read|open|explain)|(run|commit|push|show|read|open|explain|go|yes|no|ok|thanks|start|wrap up|save state)\b)/i;

export function looksLikeRequirement(text) {
  const t = String(text ?? '').trim();
  if (t.length < 25 || NOT_REQ.test(t) || /<(command-|local-command|system-reminder)/.test(t)) return false;
  return STRONG.test(t) || MEDIUM.test(t);
}

const reqWords = (s) => new Set(String(s).toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
// Share of the statement's words that appear in one REQ's title + original request.
function coverage(statement, req) {
  const a = reqWords(statement), b = reqWords(`${req.meta.title}\n${req.sections['Original request']}`);
  if (!a.size) return 1;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / a.size;
}

// Counts what this session captured (audit events carrying its id) and lists statements no REQ covers.
export function captureReport(root, sessionId, statements) {
  const reqs = listProjects(root).flatMap((p) => listReqs(reqDir(root, p)));
  const captured = listProjects(root).flatMap((p) => readAudit(reqDir(root, p)))
    .filter((e) => e.session === sessionId && e.source !== 'log' && (e.type === 'create' || e.type === 'version')).length;
  // Coverage per paragraph (two stories in one paste, captured as two REQs, are covered), but at most
  // one entry per message: a story and its acceptance criteria are one thing to capture.
  const missed = [];
  for (const s of statements) {
    const paras = String(s).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    if (!paras.some(looksLikeRequirement)) continue;
    const open = paras.filter((p) => looksLikeRequirement(p) || paras.length === 1).filter((p) => !reqs.some((r) => coverage(p, r) >= 0.6));
    const first = open.find((p) => !/^#*\s*acceptance criteria/i.test(p)) ?? open[0];
    if (first && !missed.includes(first)) missed.push(first);
  }
  return { captured, missed };
}

// ---------- validation ----------

export function validateProject(root, project) {
  const dir = reqDir(root, project);
  const errors = [], warnings = [];
  const pre = (m) => `${project}: ${m}`;
  for (const e of verifyAudit(dir)) errors.push(pre(e));
  const events = readAudit(dir);
  for (const l of readAuditLines(dir)) if (hasSecret(l)) { errors.push(pre('audit.jsonl contains a credential-like string')); break; }
  const reqs = listReqs(dir);
  const ids = new Set(reqs.map((r) => r.meta.id));
  for (const r of reqs) {
    const m = r.meta;
    const at = (s) => pre(`${r.file}: ${s}`);
    if (`${m.id}.md` !== r.file) errors.push(at(`id ${m.id} does not match the file name`));
    if (!STATUSES.includes(m.status)) errors.push(at(`invalid status ${m.status}`));
    if (!['proposed', 'approved'].includes(m.change_state)) errors.push(at(`change_state must be proposed or approved`));
    if (m.hold && !HOLDS.includes(m.hold)) errors.push(at(`invalid hold ${m.hold}`));
    if (m.priority && !PRIORITIES.includes(m.priority)) errors.push(at(`invalid priority ${m.priority}`));
    if (EVIDENCE_REQUIRED.has(m.status) && !m.evidence) errors.push(at(`status ${m.status} without evidence`));
    if (!r.sections['Original request']) errors.push(at('no Original request'));
    const mine = events.filter((e) => e.req_id === m.id);
    if (!mine.some((e) => e.type === 'create')) errors.push(at('no create event in audit.jsonl (written by hand?)'));
    const v = Number(m.version);
    const bumps = mine.filter((e) => e.type === 'version').length;
    if (!Number.isInteger(v) || v !== 1 + bumps) errors.push(at(`version ${m.version} but audit.jsonl records ${1 + bumps} (edited outside pbi req?)`));
    const lastStatus = mine.filter((e) => e.type === 'status').at(-1)?.new ?? 'New';
    if (m.status !== lastStatus) errors.push(at(`status ${m.status} but audit.jsonl says ${lastStatus}`));
    for (const k of RELATIONS) for (const id of splitList(m[k])) if (!ids.has(id)) warnings.push(at(`${k} ${id}: no such requirement`));
    if (hasSecret(readText(join(dir, r.file)))) errors.push(at('contains a credential-like string'));
    if (m.status === 'Completed' && !TRACE.some((k) => m[k])) warnings.push(at('Completed but no branch/PR/commit/test/release link (pbi req link)'));
    if (!r.sections['Acceptance criteria'] && !CLOSED.has(m.status)) warnings.push(at('no acceptance criteria'));
    if (IMPACT_RELATIONS.some((k) => m[k]) && !m.impact) warnings.push(at('modifies/supersedes/conflicts_with set but no impact analysis'));
    for (const id of splitList(m.impact)) if (!existsSync(join(dir, 'impact', `${id}.md`))) errors.push(at(`impact ${id}: file missing`));
  }
  for (const i of listImpacts(root, project)) {
    if (!ids.has(i.meta.req)) errors.push(pre(`impact/${i.file}: req ${i.meta.req} does not exist`));
    if (i.meta.decision_state !== 'decided') warnings.push(pre(`impact/${i.file}: decision pending`));
  }
  return { errors, warnings };
}

export function validate(root, project) {
  const projects = project ? [resolveProject(root, project)] : listProjects(root);
  const out = { errors: [], warnings: [] };
  for (const p of projects) {
    const r = validateProject(root, p);
    out.errors.push(...r.errors);
    out.warnings.push(...r.warnings);
  }
  return out;
}
