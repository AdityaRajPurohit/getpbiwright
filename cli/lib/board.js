// The board: one self-contained HTML page per workspace (client data, gitignored under .getpbiwright/)
// plus one global page across workspaces built from ledger copies that hold no names, titles or objects.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';
import { readText, today, writeAtomic, withFileLock } from './fsutil.js';
import { parseCsv, toCsv } from './table.js';
import { getLevel } from './state.js';
import { listFacts } from './kb.js';
import { listReports, reportsOf } from './reports.js';
import { stageState } from './release.js';
import {
  listProjects, reqDir, projectDir, relationText, dashboardData, boardSummary, listImpacts, listReqs, splitWork, readAudit, verifyAudit, splitList, seenByClient, CLOSED, TRACE,
} from './req.js';

export const LEDGER_COLS = ['key', 'started', 'workspace', 'project', 'name', 'wall_min', 'agent_min', 'turns', 'cost_usd',
  'tokens_total', 'tokens_output', 'reqs_touched', 'objects_touched', 'done', 'client_visible', 'validate', 'level', 'model'];

export const homeDir = (o = {}) => o.home ?? process.env.GETPBIWRIGHT_HOME ?? join(homedir(), '.config', 'getpbiwright');
const localLedger = (root) => join(root, '.getpbiwright', 'ledger.csv');
const slug = (root) => basename(root).replace(/[^\w.-]+/g, '_') || 'workspace';

function readLedger(file) {
  const rows = existsSync(file) ? parseCsv(readText(file)) : [];
  if (!rows.length) return [];
  const head = rows[0];
  return rows.slice(1).map((r) => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ''])));
}

function upsert(file, row) {
  // Read and write under one lock: two sessions ending a turn together must both keep their row.
  withFileLock(`${file}.lock`, () => {
    const rows = readLedger(file).filter((r) => r.key !== row.key);
    rows.push(row);
    writeAtomic(file, toCsv([LEDGER_COLS, ...rows.map((r) => LEDGER_COLS.map((k) => r[k] ?? ''))]));
  });
}

// What one session finished, from the audit log, so sessions open side by side never count each other's work.
function finishedBy(root, key) {
  let done = 0, visible = 0;
  for (const p of listProjects(root)) {
    const dir = reqDir(root, p);
    const ids = new Set(readAudit(dir).filter((e) => e.session === key && e.field === 'status' && e.new === 'Completed').map((e) => e.req_id));
    if (!ids.size) continue;
    const { requests, work, additional } = splitWork(listReqs(dir));
    const mine = (rs) => rs.filter((r) => ids.has(r.meta.id) && r.meta.status === 'Completed');
    done += mine(requests).length;
    visible += mine([...requests, ...additional]).filter((r) => seenByClient(r, work)).length;
  }
  return { done: String(done), client_visible: String(visible) };
}

// One row per session (same key = same session, updated each turn). The global copy keeps counts only:
// a task name or an object name can name a client.
export function recordSession(root, row, o = {}) {
  if (!row?.key) throw new Error('a ledger row needs a key');
  const full = Object.fromEntries(LEDGER_COLS.map((k) => [k, String(row[k] ?? '').replace(/[\r\n]+/g, ' ')]));
  Object.assign(full, finishedBy(root, full.key), { workspace: slug(root) });
  upsert(localLedger(root), full);
  const count = (v) => String(splitList(v).length || '');
  upsert(join(homeDir(o), 'ledger', `${slug(root)}.csv`), { ...full, name: '', objects_touched: count(full.objects_touched), reqs_touched: count(full.reqs_touched) });
}

// The text under one `## heading` of a project's NOTES.md, at most `max` characters.
function note(root, p, heading, max = 600) {
  const text = readText(join(projectDir(root, p), 'NOTES.md')).replace(/\r\n/g, '\n');
  const at = text.split('\n').findIndex((l) => l.trimEnd() === `## ${heading}`);
  if (at < 0) return '';
  const rest = text.split('\n').slice(at + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  const body = rest.slice(0, end < 0 ? undefined : end).join('\n').trim();
  return body.length > max ? `${body.slice(0, max)}…` : body;
}

// What the Releases tab shows. Without publish.json there is none. Never IDs, settings or files; the client copy gets
// report names and the date of the last good publish to the last stage, nothing else.
function releaseData(root, p, state, client) {
  const { stages, error, waiting, goesTo, history } = state;
  if (client) {
    const last = stages.at(-1)?.name;
    // A baseline says the report was already there, not when it was published.
    const published = state.reports.map((r) => ({ name: r.name, ...r.at[last] })).filter((r) => r.state === 'recorded').map((r) => ({ name: r.name, date: r.date, before: r.method === 'baseline' }));
    return published.length ? { published } : undefined;
  }
  if (!stages.length && !error) return undefined;
  const open = waiting[stages.at(-1)?.name] ?? [];
  return {
    error, stages: stages.map((s) => ({ name: s.name, workspace: s.workspace })), reports: state.reports, folders: listReports(root, p).map((r) => r.name),
    // Each finished item once, under the stage it goes to next.
    waiting: stages.map((s) => ({ stage: s.name, ids: open.filter((id) => goesTo[id] === s.name) })),
    history: history.map(({ id, date, stage, reports, reqs, method, result, note }) => ({ id, date, stage, reports, reqs, method, result, note })),
  };
}

function projectData(root, p, client = false) {
  const d = dashboardData(root, p);
  const impacts = listImpacts(root, p).map((i) => ({ id: i.meta.id, req: i.meta.req, objects: splitList(i.meta.objects), decision: i.meta.decision_state }));
  const activity = {};
  for (const e of readAudit(reqDir(root, p))) {
    if (client && e.type === 'release') continue;
    const k = today(new Date(e.ts));
    activity[k] = (activity[k] ?? 0) + 1;
  }
  const blocked = new Map(d.blocked.map((b) => [b.r.meta.id, b.why]));
  const part = (id) => d.work.get(id) ?? [];
  const state = stageState(root, p);
  const reports = client ? [] : listReports(root, p);
  const releases = releaseData(root, p, state, client);
  const row = ({ meta: m, sections, history }) => ({
    id: m.id, title: m.title, status: m.status, priority: m.priority ?? '', kind: m.kind ?? '',
    hold: m.hold ?? '', blockedWhy: blocked.get(m.id) ?? '', approved: m.change_state === 'approved', evidence: m.evidence ?? '',
    trace: Object.fromEntries(TRACE.map((k) => [k, m[k] ?? ''])), created: m.created, updated: m.updated,
    objects: [...new Set([...splitList(m.objects), ...part(m.id).flatMap((w) => splitList(w.meta.objects)), ...impacts.filter((i) => i.req === m.id).flatMap((i) => i.objects)])],
    goesTo: state.error ? null : state.goesTo[m.id], // null: nobody can tell. boardData takes it out of the client copy
    ...(reports.length > 1 ? { report: reportsOf({ meta: m }, reports).join(', ') } : {}),
    client_visible: seenByClient({ meta: m }, d.work), open: !CLOSED.has(m.status), hasAcceptance: Boolean(sections['Acceptance criteria']),
    // The words, history and relations stay out of the client copy.
    ...(client ? {} : {
      version: m.version, source: m.source ?? '', external_ref: m.external_ref ?? '', external_url: /^https?:\/\//i.test(m.external_url ?? '') ? m.external_url : '',
      original: sections['Original request'], interpretation: sections['Interpretation (AI)'], acceptance: sections['Acceptance criteria'],
      history, relations: relationText(m), holdReason: holdReason(m.hold, history),
      question: hasQuestion(sections['Interpretation (AI)']), page: pageOf(sections), work: part(m.id).map((w) => ({ id: w.meta.id, title: w.meta.title, updated: w.meta.updated })),
    }),
  });
  const reqs = d.reqs.map(row);
  // The client copy shows additional work only when it is marked as something the client sees.
  const additional = d.additional.filter((r) => !client || r.meta.client_visible === 'yes').map((r) => ({ ...row(r), additional: true }));
  return {
    name: p, reqs, additional, impacts: client ? impacts.filter((i) => reqs.some((r) => r.id === i.req)) : impacts, activity, chainOk: verifyAudit(reqDir(root, p)).length === 0,
    awaiting: d.awaiting.map((r) => r.meta.id), check: d.check.map((r) => r.meta.id), noEvidence: d.noEvidence.map((r) => r.meta.id),
    pendingImpact: d.pendingImpact, conflicts: d.conflicts.map((r) => r.meta.id),
    ...(releases ? { releases } : {}), ...(reports.length > 1 ? { reports: reports.map((r) => r.name) } : {}),
    ...(client ? {} : { inbox: d.inbox, nextStep: note(root, p, 'Next step') }),
  };
}

// A question the agent wrote under "Open questions:" in its interpretation and nobody has answered ("- Resolved ..." is answered).
const hasQuestion = (text) => (String(text).split(/^open questions:[ \t]*$/im)[1] ?? '').trimStart().split('\n').some((l) => /^- (?!resolved\b)/i.test(l));

// The report page a request is about: a "Page: Overview" line in the interpretation or, for an imported row, in the
// original. Other column names people use follow; the text stops at "|" and a longer line is prose, not a name.
const PAGE_KEYS = ['(?:report )?page', 'tab', 'section', 'area', 'tracker'].map((k) => new RegExp(`^${k}[ \\t]*:[ \\t]*([^|\\n]{1,60})(?:\\||$)`, 'im'));
function pageOf(sections) {
  for (const k of PAGE_KEYS) for (const s of ['Interpretation (AI)', 'Original request']) {
    const m = String(sections[s] ?? '').replace(/\r/g, '').match(k)?.[1].trim();
    if (m) return m;
  }
  return '';
}

// Which requests a session worked on, from the audit log (an event's session is the ledger key). Work logged for a
// request counts as that request, additional works keep their name, internal work is left out.
function touchedBy(root) {
  const out = new Map();
  for (const p of listProjects(root)) {
    const { requests, work, additional } = splitWork(listReqs(reqDir(root, p)));
    const as = new Map([...requests.map((r) => [r.meta.id, [r.meta.id]]), ...additional.map((r) => [r.meta.id, ['Additional Works']])]);
    for (const [id, rs] of work) for (const r of rs) as.set(r.meta.id, [...(as.get(r.meta.id) ?? []), id]);
    for (const e of readAudit(reqDir(root, p))) for (const id of e.session ? splitList(e.req_id) : []) for (const x of as.get(id) ?? []) out.set(e.session, (out.get(e.session) ?? new Set()).add(x));
  }
  return out;
}

const quoted = (s) => (/[^\w.-]/.test(s) ? `"${s}"` : s);

// The reason given when the current hold was set; it lives in the history line.
const holdReason = (hold, history) => (hold ? [...String(history).matchAll(/hold → (\w+)(?:: (.+))?$/gm)].at(-1)?.[2] ?? '' : '');

// What the releases of the projects ask for. `short` is the headline, the same on the board and in the band.
function releaseTrouble(projects) {
  for (const p of projects) {
    if (p.releases?.error) return { tone: 'failed', project: p.name, short: 'Correct publish.json', text: `${p.releases.error}. The stages are not shown until it is corrected.` };
    for (const r of p.releases?.reports ?? []) for (const s of p.releases.stages) {
      const { failed, state } = r.at[s.name];
      if (failed) return { tone: 'failed', project: p.name, stage: s.name, report: r.name, short: `Publish ${r.name} to ${s.name} again`, text: `The publish on ${failed} failed. ${state === 'recorded' ? 'The version before it should still be there.' : 'Nothing was published there before.'}` };
    }
  }
  return undefined;
}
function releaseNext(projects) {
  for (const p of projects) {
    const rows = new Map([...p.reqs, ...p.additional].filter((r) => r.status === 'Completed').map((r) => [r.id, r]));
    const lists = (p.releases?.waiting ?? []).map((w) => ({ stage: w.stage, rows: w.ids.map((id) => rows.get(id)).filter(Boolean) }));
    // The stage nearest to the client first.
    const at = lists.findLast((w) => w.rows.length);
    if (!at) continue;
    const n = lists.reduce((a, w) => a + w.rows.length, 0), last = lists.at(-1).stage;
    const on = p.reports ? p.reports.filter((x) => at.rows.some((r) => `, ${r.report}, `.includes(`, ${x}, `))) : [p.releases.folders[0] ?? p.name];
    const report = on.join(', '), unnamed = p.reports ? at.rows.filter((r) => !r.report).length : 0;
    return { tone: 'release', project: p.name, stage: at.stage, report, short: `Publish${on.length > 2 ? ` ${on.length} reports` : report ? ` ${on.join(' and ')}` : ''} to ${at.stage}`,
      text: `${n} finished change${n > 1 ? 's are' : ' is'} not in ${last} yet.${unnamed ? ` ${unnamed} of them ${unnamed > 1 ? 'do' : 'does'} not say which report: set it with pbi req report.` : ''}` };
  }
  return undefined;
}

// The single most urgent thing, in this order: broken audit chain, blocked, changed after a yes, a failed publish, built and
// waiting to be checked or published, finished and not in the last stage, missing evidence, client-visible work finished this week, the next request to start. The client view says it to the client.
function nextAction(projects, client = false) {
  const all = projects.flatMap((p) => p.reqs.map((r) => ({ ...r, project: p.name })));
  const bad = projects.find((p) => !p.chainOk);
  if (bad) return { tone: 'broken', project: bad.name, text: client ? `${bad.name}: the change log failed its integrity check.` : `${bad.name}: the audit log was edited by hand. Restore audit.jsonl from git.`, cmd: 'pbi req validate' };
  const b = all.find((r) => r.open && r.blockedWhy);
  // "hold: blocked" says nothing new next to "blocked"; a depends_on reason does.
  const why = b && b.blockedWhy.replace(/^hold:\s*/, '');
  const at = (r) => ({ id: r.id, project: r.project, title: r.title });
  if (b) return { ...at(b), tone: 'blocked', text: client ? `${b.id} ${b.title} is on hold${why === 'blocked' ? '' : ` (${why})`}.` : `${b.id} ${b.title} is blocked${why === 'blocked' ? '' : ` (${why})`}. Unblock it or tell the client.` };
  const a = projects.flatMap((p) => p.awaiting.map((id) => all.find((r) => r.id === id && r.project === p.name)))[0];
  if (a) return { ...at(a), tone: 'waiting', text: client ? `${a.id} ${a.title} waits for your approval.` : `${a.id} ${a.title} changed after it was approved. Ask the client, then record who agreed and when.`, cmd: `pbi req approve ${a.id} --project ${quoted(a.project)} --evidence "..."` };
  const trouble = client ? undefined : releaseTrouble(projects);
  if (trouble) return trouble;
  const k = client ? undefined : all.filter((r) => r.open && !r.hold && ['Implemented', 'Tested'].includes(r.status)).sort((x, y) => (x.status === 'Tested' ? 0 : 1) - (y.status === 'Tested' ? 0 : 1))[0];
  if (k?.status === 'Tested' && k.goesTo === '') return { ...at(k), tone: 'finish', text: `${k.id} ${k.title} is tested and published. Mark it completed.` };
  if (k) return { ...at(k), tone: k.status === 'Tested' ? 'publish' : 'check', ...(k.goesTo ? { stage: k.goesTo } : {}),
    text: k.status === 'Tested' ? `${k.id} ${k.title} is tested. Publish it${k.goesTo ? ` to ${k.goesTo}` : ''}, then mark it completed.` : `${k.id} ${k.title} is built. Check it, then publish it.` };
  const rel = client ? undefined : releaseNext(projects);
  if (rel) return rel;
  // Only approved work: a quick fix logged after the fact has no proof by design and must not crowd this line.
  const e = client ? undefined : projects.flatMap((p) => p.noEvidence.map((id) => all.find((r) => r.id === id && r.project === p.name))).find((r) => r?.approved);
  if (e) return { ...at(e), tone: 'evidence', text: `${e.id} ${e.title} is ${e.status.toLowerCase()} but has no proof yet. Add a commit, test or release link.`, cmd: `pbi req link ${e.id} --project ${quoted(e.project)} --commit ...` };
  const extra = projects.flatMap((p) => p.additional.map((r) => ({ ...r, project: p.name })));
  const v = [...all, ...extra].filter((r) => r.status === 'Completed' && r.client_visible && (r.goesTo === undefined || r.goesTo === '') && Date.now() - Date.parse(`${r.updated}T00:00:00`) < 7 * 864e5);
  // REQ ids restart in each project: name the project when the changes span more than one.
  const many = new Set(v.map((r) => r.project)).size > 1;
  const ids = v.slice(0, 3).map((r) => (many ? `${r.project}: ` : '') + (r.additional ? r.title : r.id)).join(', ');
  if (v.length) return { tone: 'visible', count: v.length, text: client ? `${v.length} change${v.length > 1 ? 's' : ''} finished this week change${v.length > 1 ? '' : 's'} what you see: ${v.slice(0, 3).map((r) => (r.additional ? r.title : r.id)).join(', ')}.` : `${v.length} change${v.length > 1 ? 's' : ''} finished this week touch what the client sees (${ids}). Mention them in your next update.` };
  const rank = (r) => ['Must', 'Should', '', 'Could', "Won't"].indexOf(r.priority);
  const t = client ? undefined : all.filter((r) => r.open && !r.hold && ['New', 'Under Analysis', 'Approved'].includes(r.status)).sort((x, y) => x.question - y.question || rank(x) - rank(y))[0];
  if (t && !all.some((r) => r.status === 'In Progress')) return { ...at(t), tone: 'start', text: `${t.id} ${t.title} is next on the list.` };
  return { tone: 'clear', text: client ? 'Nothing is waiting on you.' : 'Nothing needs you right now.' };
}

// The newest knowledge base facts, one line each.
function recentFacts(root, n = 6) {
  return listFacts(root).map((f) => ({ file: f.file, type: f.meta.type ?? '', subject: f.meta.subject ?? '', verified: f.meta.verified ?? '', body: f.body.trim().split('\n')[0].slice(0, 200) }))
    .sort((a, b) => b.verified.localeCompare(a.verified)).slice(0, n);
}

// What the band shows: the counts, the one next thing and the projects a new requirement can go to.
export function bandSummary(root) {
  const projects = listProjects(root);
  return { ...boardSummary(root), next: nextAction(projects.map((p) => projectData(root, p))), projects };
}

export function boardData(root, o = {}) {
  const projects = listProjects(root).map((p) => projectData(root, p, Boolean(o.client)));
  const next = nextAction(projects, Boolean(o.client));
  const nexts = projects.map((p) => nextAction([p], Boolean(o.client)));
  if (!o.client) for (const p of projects) if (p.releases) p.releases.next = releaseTrouble([p]) ?? releaseNext([p]);
  if (o.client) for (const p of projects) for (const r of [...p.reqs, ...p.additional]) delete r.goesTo;
  const touched = o.client ? new Map() : touchedBy(root);
  const sessions = o.client ? [] : readLedger(localLedger(root)).map((s) => ({ ...s, reqs_touched: [...(touched.get(s.key) ?? [])].join(', ') || s.reqs_touched }));
  return {
    kind: 'workspace', client: Boolean(o.client), generated: new Date().toISOString(), workspace: basename(root),
    level: o.client ? '' : getLevel(root), summary: boardSummary(root), chainOk: projects.every((p) => p.chainOk),
    next, projects: projects.map((p, i) => ({ ...p, next: nexts[i] })), sessions,
    facts: o.client ? [] : recentFacts(root),
  };
}

export function globalData(o = {}) {
  const dir = join(homeDir(o), 'ledger');
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.csv')) : [];
  // Ledger copies only (no names, no objects): safe to show across clients.
  const sessions = files.flatMap((f) => readLedger(join(dir, f)).map((r) => ({ ...r, name: '', objects_touched: r.objects_touched.replace(/\D/g, '') })));
  return { kind: 'global', generated: new Date().toISOString(), sessions };
}

const TEMPLATE = new URL('../../templates/board.html', import.meta.url);
// JSON inside <script>: escape < so no value can close the tag.
export function renderBoard(data, nonce = '') {
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const html = readFileSync(TEMPLATE, 'utf8').replace('/*__BOARD_DATA__*/null', () => json);
  return nonce ? html.replace('<script>', `<script nonce="${nonce}">`) : html;
}

export function writeBoards(root, o = {}) {
  const out = {};
  if (root) {
    const data = boardData(root, o);
    // The client copy is its own file, so the rebuild after every turn never overwrites it.
    out.workspace = join(root, '.getpbiwright', o.client ? 'board-client.html' : 'board.html');
    writeAtomic(out.workspace, renderBoard(data));
  }
  out.global = join(homeDir(o), 'board.html');
  writeAtomic(out.global, renderBoard(globalData(o)));
  return out;
}
