// The board: one self-contained HTML page per workspace (client data, gitignored under .getpbiwright/)
// plus one global page across workspaces built from ledger copies that hold no names, titles or objects.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';
import { readText, writeAtomic, withFileLock } from './fsutil.js';
import { parseCsv, toCsv } from './table.js';
import { getLevel } from './state.js';
import {
  listProjects, reqDir, dashboardData, boardSummary, listImpacts, readAudit, verifyAudit, splitList, CLOSED, TRACE,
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

// One row per session (same key = same session, updated each turn). The global copy keeps counts only:
// a task name or an object name can name a client.
export function recordSession(root, row, o = {}) {
  if (!row?.key) throw new Error('a ledger row needs a key');
  const full = Object.fromEntries(LEDGER_COLS.map((k) => [k, String(row[k] ?? '').replace(/[\r\n]+/g, ' ')]));
  full.workspace = slug(root);
  upsert(localLedger(root), full);
  const count = (v) => String(splitList(v).length || '');
  upsert(join(homeDir(o), 'ledger', `${slug(root)}.csv`), { ...full, name: '', objects_touched: count(full.objects_touched), reqs_touched: count(full.reqs_touched) });
}

const day = (ts) => String(ts ?? '').slice(0, 10);

function projectData(root, p) {
  const d = dashboardData(root, p);
  const impacts = listImpacts(root, p).map((i) => ({ id: i.meta.id, req: i.meta.req, objects: splitList(i.meta.objects), decision: i.meta.decision_state }));
  const activity = {};
  for (const e of readAudit(reqDir(root, p))) {
    const k = day(e.ts);
    activity[k] = (activity[k] ?? 0) + 1;
  }
  const blocked = new Map(d.blocked.map((b) => [b.r.meta.id, b.why]));
  const reqs = d.reqs.map(({ meta: m, sections }) => ({
    id: m.id, title: m.title, status: m.status, priority: m.priority ?? '', kind: m.kind ?? '',
    hold: m.hold ?? '', blockedWhy: blocked.get(m.id) ?? '', approved: m.change_state === 'approved', evidence: m.evidence ?? '',
    trace: Object.fromEntries(TRACE.map((k) => [k, m[k] ?? ''])), created: m.created, updated: m.updated,
    objects: [...new Set([...splitList(m.objects), ...impacts.filter((i) => i.req === m.id).flatMap((i) => i.objects)])],
    client_visible: m.client_visible === 'yes', open: !CLOSED.has(m.status), hasAcceptance: Boolean(sections['Acceptance criteria']),
  }));
  return {
    name: p, reqs, impacts, activity, chainOk: verifyAudit(reqDir(root, p)).length === 0,
    awaiting: d.awaiting.map((r) => r.meta.id), noEvidence: d.noEvidence.map((r) => r.meta.id),
    pendingImpact: d.pendingImpact, conflicts: d.conflicts.map((r) => r.meta.id),
  };
}

// The single most urgent thing, in this order: broken audit chain, blocked, awaiting approval, missing evidence,
// client-visible work finished this week. The client view says it to the client.
function nextAction(projects, client = false) {
  const all = projects.flatMap((p) => p.reqs.map((r) => ({ ...r, project: p.name })));
  const bad = projects.find((p) => !p.chainOk);
  if (bad) return { tone: 'broken', text: client ? `${bad.name}: the change log failed its integrity check.` : `${bad.name}: audit chain broken. Run pbi req validate and restore audit.jsonl from git.` };
  const b = all.find((r) => r.open && r.blockedWhy);
  // "hold: blocked" says nothing new next to "blocked"; a depends_on reason does.
  const why = b && b.blockedWhy.replace(/^hold:\s*/, '');
  if (b) return { tone: 'blocked', text: client ? `${b.id} ${b.title} is on hold${why === 'blocked' ? '' : ` (${why})`}.` : `${b.id} ${b.title} is blocked${why === 'blocked' ? '' : ` (${why})`}. Unblock it or tell the client.` };
  const a = projects.flatMap((p) => p.awaiting.map((id) => all.find((r) => r.id === id && r.project === p.name)))[0];
  if (a) return { tone: 'waiting', text: client ? `${a.id} ${a.title} waits for your approval.` : `${a.id} ${a.title} waits for client approval. Ask, then pbi req approve ${a.id} --evidence "...".` };
  // Only approved work: a quick fix logged after the fact has no proof by design and must not crowd this line.
  const e = client ? undefined : projects.flatMap((p) => p.noEvidence.map((id) => all.find((r) => r.id === id && r.project === p.name))).find((r) => r?.approved);
  if (e) return { tone: 'evidence', text: `${e.id} ${e.title} is ${e.status} without evidence or a link. Add it with pbi req link ${e.id}.` };
  const v = all.filter((r) => r.status === 'Completed' && r.client_visible && Date.now() - Date.parse(`${r.updated}T00:00:00`) < 7 * 864e5);
  // REQ ids restart in each project: name the project when the changes span more than one.
  const many = new Set(v.map((r) => r.project)).size > 1;
  const ids = v.slice(0, 3).map((r) => (many ? `${r.project} ${r.id}` : r.id)).join(', ');
  if (v.length) return { tone: 'visible', text: client ? `${v.length} change${v.length > 1 ? 's' : ''} finished this week change${v.length > 1 ? '' : 's'} what you see: ${v.slice(0, 3).map((r) => r.id).join(', ')}.` : `${v.length} change${v.length > 1 ? 's' : ''} finished this week touch what the client sees (${ids}). Mention them in your next update.` };
  return { tone: 'clear', text: client ? 'Nothing is waiting on you.' : 'Nothing needs you right now.' };
}

export function boardData(root, o = {}) {
  const projects = listProjects(root).map((p) => projectData(root, p));
  const sessions = o.client ? [] : readLedger(localLedger(root));
  return {
    kind: 'workspace', client: Boolean(o.client), generated: new Date().toISOString(), workspace: basename(root),
    level: o.client ? '' : getLevel(root), summary: boardSummary(root), chainOk: projects.every((p) => p.chainOk),
    next: nextAction(projects, Boolean(o.client)), projects, sessions,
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
export function renderBoard(data) {
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return readFileSync(TEMPLATE, 'utf8').replace('/*__BOARD_DATA__*/null', () => json);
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
