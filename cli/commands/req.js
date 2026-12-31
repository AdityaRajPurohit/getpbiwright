import { isAbsolute, resolve } from 'node:path';
import { findWorkspace } from '../lib/workspace.js';
import {
  addReq, logReq, boardSummary, changeReq, setStatus, approveReq, setHold, linkReq, setReport, refreshViews, createImpact, updateImpact, exportReqs, validate, resolveProject, listProjects, TRACE,
} from '../lib/req.js';
import { bandSummary } from '../lib/board.js';
import { planImport, formatPlan, applyImport } from '../lib/req-import.js';

export const USAGE = `usage: pbi req <command> [--project P]
  add     --title T [--kind K] [--report R] [--set priority=Must|Should|Could|Won't] [--source S] [--external-ref ID] [--external-url URL] [--set rel=REQ-x] [--draft F] [--interpretation T] [--acceptance T] -- <user's words>
  change  <REQ-id> --reason R [--draft F] [--set k=v]... [--approved --evidence E]
  log     "<what you changed>" [--for REQ-x[,REQ-y]] [--kind fix|improve|refactor|perf|cleanup|feature] [--report R] [--objects "Sales[Margin], ..."] [--client-visible yes|no]
          (model or report work already done. --for: part of what was asked; without it: Additional Works;
           with --client-visible no: internal, not on the board)
  status  <REQ-id> <Status> [--evidence E] [--reason R]
  approve <REQ-id> --evidence E
  hold    <REQ-id> blocked|deferred|none [--reason R]
  link    <REQ-id> [--branch B] [--pr P] [--commit C] [--test T] [--release R]
  report  <REQ-id> "<report>[, <report>]"|none   (which report it is about; a project with one report needs none)
  impact  new <REQ-id> [--objects "A, B"]  |  impact <IMPACT-id> [--objects "A, B"] [--decision D]
  import  [file] [--apply] [--include-possible]   (no file: every file in requirements/inbox/)
  export  [--csv]   (report only: requirements/export/requirements.xlsx or .csv)
  index | validate | summary [--json]
common: --session ID --actor NAME
`;

export class UsageError extends Error {}
const COMMON = ['project', 'session', 'actor', 'source'];
const SPEC = {
  add: { values: [...COMMON, 'kind', 'report', 'objects', 'title', 'external-ref', 'external-url', 'draft', 'interpretation', 'acceptance', 'evidence', 'reason'], multi: ['set'], bools: ['approved'] },
  change: { values: [...COMMON, 'objects', 'reason', 'draft', 'original', 'interpretation', 'acceptance', 'evidence'], multi: ['set'], bools: ['approved'] },
  log: { values: [...COMMON, 'for', 'kind', 'report', 'objects', 'reason', 'client-visible'] },
  summary: { values: COMMON, bools: ['json'] },
  status: { values: [...COMMON, 'evidence', 'reason'] },
  approve: { values: [...COMMON, 'evidence'] },
  hold: { values: [...COMMON, 'reason'] },
  link: { values: [...COMMON, ...TRACE] },
  report: { values: COMMON },
  impact: { values: [...COMMON, 'objects', 'decision'] },
  import: { values: COMMON, bools: ['apply', 'include-possible'] },
  export: { values: COMMON, bools: ['csv', 'xlsx'] },
  index: { values: COMMON },
  validate: { values: COMMON },
};

// Flags anywhere; `--` ends flags and the rest is the body. PowerShell drops `--`, so bare words also count as body.
export function parseArgs(rest, spec) {
  const values = new Set(spec.values ?? []), multi = new Set(spec.multi ?? []), bools = new Set(spec.bools ?? []);
  const flags = {}, pos = [];
  let body = null;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--') { body = rest.slice(i + 1).join(' '); break; }
    if (!a.startsWith('--')) { pos.push(a); continue; }
    const k = a.slice(2);
    if (bools.has(k)) { flags[k] = true; continue; }
    if (!values.has(k) && !multi.has(k)) throw new UsageError(`unknown flag: ${a}`);
    const v = rest[++i];
    if (v === undefined) throw new UsageError(`${a} needs a value`);
    if (multi.has(k)) (flags[k] ??= []).push(v); else flags[k] = v;
  }
  return { flags, pos, body };
}

function sets(list = []) {
  const out = {};
  for (const kv of list) {
    const m = kv.match(/^([\w-]+)=(.*)$/);
    if (!m) throw new UsageError(`--set needs key=value, got: ${kv}`);
    out[m[1].replace(/-/g, '_')] = m[2];
  }
  return out;
}

export default function run(args, ctx) {
  // `pbi req --project X log ...` is `pbi req log --project X ...`. The flags go first: after `--` they would be the client's words.
  const lead = [];
  while (args.length > 1 && COMMON.includes(args[0]?.replace(/^--/, '')) && args[0].startsWith('--')) { lead.push(...args.slice(0, 2)); args = args.slice(2); }
  const sub = args[0], rest = [...lead, ...args.slice(1)];
  if (!SPEC[sub]) { ctx.err(USAGE); return 2; }
  const root = findWorkspace(ctx.cwd);
  if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
  let a;
  try { a = parseArgs(rest, SPEC[sub]); } catch (e) {
    if (e instanceof UsageError) { ctx.err(`${e.message}\n${USAGE}`); return 2; }
    throw e;
  }
  const f = a.flags;
  const path = (p) => (p && !isAbsolute(p) ? resolve(ctx.cwd, p) : p);
  const base = { project: f.project, session: f.session, actor: f.actor, source: f.source };
  const need = (cond, msg) => { if (!cond) throw new UsageError(msg); };
  try {
    if (sub === 'add') {
      const body = a.body ?? (a.pos.length ? a.pos.join(' ') : undefined);
      const r = addReq(root, {
        ...base, title: f.title, external_ref: f['external-ref'], external_url: f['external-url'], set: sets(f.set),
        draft: path(f.draft), original: body, interpretation: f.interpretation, acceptance: f.acceptance,
        approved: f.approved, evidence: f.evidence, reason: f.reason, objects: f.objects, kind: f.kind, report: f.report,
      });
      ctx.out(`created ${r.id} (${r.file})\n`);
      if (r.impact) ctx.out(`impact analysis ${r.impact} created: show it to the user; the decision is theirs\n`);
    } else if (sub === 'change') {
      need(a.pos[0], 'change needs a REQ id');
      const body = a.body ?? (a.pos.length > 1 ? a.pos.slice(1).join(' ') : undefined);
      const r = changeReq(root, {
        ...base, id: a.pos[0], reason: f.reason, draft: path(f.draft), original: f.original ?? body,
        interpretation: f.interpretation, acceptance: f.acceptance, set: sets(f.set), approved: f.approved, evidence: f.evidence, objects: f.objects,
      });
      ctx.out(`changed ${r.id} to v${r.version} (${r.changed.join(', ')})\n`);
      if (r.impact) ctx.out(`impact analysis ${r.impact} created (${r.impactFor.join(', ')}): show it to the user; the decision is theirs\n`);
    } else if (sub === 'log') {
      const title = a.body ?? a.pos.join(' ');
      need(title.trim(), 'log needs a description of the change');
      const cv = f['client-visible'];
      if (cv !== undefined && !['yes', 'no'].includes(cv)) throw new UsageError('--client-visible must be yes or no');
      const r = logReq(root, { ...base, title, for: f.for, kind: f.kind, report: f.report, objects: f.objects, reason: f.reason, ...(cv ? { set: { client_visible: cv } } : {}) });
      const as = { part: `part of ${r.parents.join(', ')}`, internal: 'internal, not on the board', additional: 'Additional Works; if it was asked for, use --for REQ-x' }[r.type];
      ctx.out(`logged ${r.id} (${r.kind}, Completed) in ${r.file}: ${as}\n`);
    } else if (sub === 'summary') {
      const s = f.json ? bandSummary(root) : boardSummary(root);
      ctx.out(f.json ? `${JSON.stringify(s)}\n`
        : `${s.open} open · ${s.todo} to do · ${s.check} to check or publish · ${s.awaiting} need a new yes · ${s.blocked} blocked · ${s.missingEvidence} missing evidence · ${s.doneWeek} done this week · ${s.additionalWeek} additional (${s.clientVisibleWeek} client-visible) · audit chain ${s.chainOk ? 'ok' : 'BROKEN'}\n`);
    } else if (sub === 'status') {
      need(a.pos.length >= 2, 'status needs a REQ id and a status');
      const r = setStatus(root, { ...base, id: a.pos[0], status: a.pos.slice(1).join(' '), evidence: f.evidence, reason: f.reason });
      ctx.out(`${r.id}: ${r.old} → ${r.new}\n`);
    } else if (sub === 'approve') {
      need(a.pos[0], 'approve needs a REQ id');
      const r = approveReq(root, { ...base, id: a.pos[0], evidence: f.evidence });
      ctx.out(`${r.id}: current version approved\n`);
    } else if (sub === 'hold') {
      need(a.pos.length === 2, 'hold needs a REQ id and blocked|deferred|none');
      const r = setHold(root, { ...base, id: a.pos[0], hold: a.pos[1], reason: f.reason });
      ctx.out(`${r.id}: hold ${r.new || 'none'}\n`);
    } else if (sub === 'link') {
      need(a.pos[0], 'link needs a REQ id');
      const r = linkReq(root, { ...base, id: a.pos[0], links: Object.fromEntries(TRACE.map((k) => [k, f[k]])) });
      ctx.out(`${r.id}: linked\n`);
    } else if (sub === 'report') {
      need(a.pos.length >= 2, 'report needs a REQ id and a report name');
      const r = setReport(root, { ...base, id: a.pos[0], report: a.pos.slice(1).join(' ') });
      ctx.out(`${r.id}: report ${r.new || 'none'}\n`);
    } else if (sub === 'impact') {
      if (a.pos[0] === 'new') {
        need(a.pos[1], 'impact new needs a REQ id');
        const r = createImpact(root, { ...base, id: a.pos[1], objects: f.objects });
        ctx.out(`created ${r.id} (affected: ${r.affected.map((x) => x.id).join(', ') || 'none'})\n`);
      } else {
        need(a.pos[0], 'impact needs new <REQ-id> or an IMPACT id');
        const r = updateImpact(root, { ...base, impact: a.pos[0], objects: f.objects, decision: f.decision });
        ctx.out(`updated ${r.id}\n`);
      }
    } else if (sub === 'import') {
      const o = { ...base, file: path(a.pos[0]), includePossible: f['include-possible'] };
      if (!f.apply) ctx.out(formatPlan(root, planImport(root, o)));
      else for (const l of applyImport(root, o).results) ctx.out(l + '\n');
    } else if (sub === 'index') {
      const ps = f.project ? [resolveProject(root, f.project)] : listProjects(root);
      for (const p of ps) { refreshViews(root, p); ctx.out(`regenerated projects/${p}/requirements/INDEX.md and DASHBOARD.md\n`); }
    } else if (sub === 'export') {
      const r = exportReqs(root, f.project, f.csv ? 'csv' : 'xlsx');
      ctx.out(`wrote ${r.file} (${r.rows} requirements; report only, never import it back)\n`);
    } else if (sub === 'validate') {
      const r = validate(root, f.project);
      for (const e of r.errors) ctx.out(`error: ${e}\n`);
      for (const w of r.warnings) ctx.out(`warning: ${w}\n`);
      ctx.out(`${r.errors.length} errors, ${r.warnings.length} warnings\n`);
      return r.errors.length ? 1 : 0;
    }
  } catch (e) {
    if (e instanceof UsageError) { ctx.err(`${e.message}\n${USAGE}`); return 2; }
    throw e;
  }
  return 0;
}
