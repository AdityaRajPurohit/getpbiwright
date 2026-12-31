// Where the reports of a project are published. projects/<P>/publish.json is optional and lists the stages in order
// (Dev, Test, Prod, any names, or one workspace). It names workspaces; it never holds a credential.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { readText, today, writeAtomic } from './fsutil.js';
import {
  projectDir, reqDir, resolveProject, assertNoSecret, withProjectLock, allocateId, appendEvent, listReqs, parseReq, readAudit, splitWork, needsNewYes, seenByClient, PROOF_DUE, NOT_STARTED,
} from './req.js';
import { listReports, siblings, reportsOf, brokenFields } from './reports.js';
import { auditProject } from './audit.js';
import { unquote } from './tmdl.js';

const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const lc = (s) => s.toLowerCase();
const isObject = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

function oneLine(value, label) {
  if (value !== undefined && typeof value !== 'string') throw new Error(`${label} must be text`);
  const v = (value ?? '').trim();
  if (/[\r\n]/.test(v)) throw new Error(`${label} must be one line`);
  assertNoSecret(v, label);
  return v;
}

// Checked the same way when read and when saved. Keys this version does not know are kept.
function checkStages(stages) {
  if (!Array.isArray(stages)) throw new Error('stages must be a list');
  const names = new Set(), workspaces = new Map();
  return stages.map((s, i) => {
    if (!isObject(s)) throw new Error(`stage ${i + 1} must have a name and a workspace`);
    const name = oneLine(s.name, `the name of stage ${i + 1}`);
    if (!name) throw new Error(`stage ${i + 1} has no name`);
    if (names.has(lc(name))) throw new Error(`two stages are called ${name}`);
    names.add(lc(name));
    const workspace = oneLine(s.workspace, `the workspace of ${name}`);
    const workspaceId = lc(oneLine(s.workspaceId, `the workspace ID of ${name}`));
    if (!workspace) throw new Error(`stage ${name} has no workspace`);
    if (workspaceId && !GUID.test(workspaceId)) throw new Error(`the workspace ID of ${name} is not a workspace ID (it is in the address of the workspace, after /groups/)`);
    // Two stages in one workspace would overwrite each other. The ID decides; without both IDs, the name does.
    for (const [other, w] of workspaces)
      if (workspaceId && w.workspaceId ? workspaceId === w.workspaceId : lc(workspace) === lc(w.workspace)) throw new Error(`${other} and ${name} are the same workspace: each stage needs its own`);
    workspaces.set(name, { workspace, workspaceId });
    if (s.settings !== undefined && !isObject(s.settings)) throw new Error(`the settings of ${name} must be name and value pairs`);
    const settings = Object.fromEntries(Object.entries(s.settings ?? {}).map(([k, v]) => {
      const value = oneLine(v, `the setting ${k} of ${name}`);
      assertNoSecret(`${k}=${value}`, `the setting ${k} of ${name}`);
      return [oneLine(k, `a setting name of ${name}`), value];
    }));
    return { ...s, name, workspace, workspaceId, settings };
  });
}

const publishFile = (root, project) => join(projectDir(root, project), 'publish.json');

function load(root, project) {
  const file = publishFile(root, project);
  if (!existsSync(file)) return { stages: [] };
  let data;
  try { data = JSON.parse(readText(file)); } catch { throw new Error('it is not valid JSON'); }
  if (!isObject(data)) throw new Error('it must hold a list called stages');
  return { ...data, stages: checkStages(data.stages) };
}

/**
 * Never throws: a file that cannot be used gives no stages and says why.
 * @returns {{ stages: { name: string, workspace: string, workspaceId: string, settings: Record<string, string> }[], error: string }}
 */
export function readPublish(root, project) {
  try { return { stages: load(root, project).stages, error: '' }; } catch (e) { return { stages: [], error: `publish.json of ${project}: ${e.message}` }; }
}

/** Writes the stages, in order. Refuses to replace a file it cannot read: that could lose what someone typed. */
export function savePublish(root, project, { stages }) {
  return withProjectLock(root, project, () => {
    let now;
    try { now = load(root, project); } catch (e) { throw new Error(`publish.json of ${project} was left as it is: ${e.message}. Correct or delete it, then try again`); }
    const next = { ...now, stages: checkStages(stages) };
    writeAtomic(publishFile(root, project), `${JSON.stringify(next, null, 2)}\n`);
    return next.stages;
  });
}

// ---------- releases ----------

// One REL-###.md per publish. What is live where is worked out from these files; nothing is written into the requests.
export const METHODS = ['desktop', 'pipeline', 'agent', 'baseline'];
const RESULTS = ['recorded', 'failed'];
const REL_FILE = /^REL-(\d{3,})\.md$/;
const releaseDir = (root, project) => join(projectDir(root, project), 'releases');
const parseList = (v) => { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } };

/** Oldest first. at: the moment it was recorded. */
export function listReleases(root, project) {
  const dir = releaseDir(root, project);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => REL_FILE.test(f)).sort((a, b) => Number(a.match(REL_FILE)[1]) - Number(b.match(REL_FILE)[1]))
    .map((f) => parseReq(readText(join(dir, f))).meta)
    .filter((m) => m.id) // an empty file is an id being claimed right now
    .map((m) => ({ id: m.id, at: m.recorded ?? '', date: m.date ?? '', stage: m.stage ?? '', workspace: m.workspace ?? '', workspaceId: m.workspace_id ?? '', reports: parseList(m.reports), reqs: parseList(m.reqs),
      items: parseList(m.items), commit: m.commit ?? '', method: m.method ?? '', result: m.result ?? '', note: m.note ?? '' }));
}

// A renamed stage keeps its releases when the workspace ID says it is the same place. Without both IDs the stage and the
// workspace must have the same names: a stage that was pointed at another workspace starts empty.
const inStage = (rel, stage) => (rel.workspaceId && stage.workspaceId ? rel.workspaceId === stage.workspaceId
  : lc(rel.stage) === lc(stage.name) && lc(rel.workspace) === lc(stage.workspace));

// Everything needed to say what is finished and where it is live.
function facts(root, project) {
  const all = listReqs(reqDir(root, project));
  const split = splitWork(all);
  const internal = new Set(split.internal);
  // The last time each request was finished or changed: a release before that moment does not hold it as it is now.
  const since = new Map();
  for (const e of readAudit(reqDir(root, project)))
    if (e.type === 'version' || (e.type === 'status' && PROOF_DUE.has(e.new) && !PROOF_DUE.has(e.old))) since.set(e.req_id, e.ts);
  const reports = listReports(root, project);
  return {
    all, reports, work: split.work,
    done: all.filter((r) => !internal.has(r) && PROOF_DUE.has(r.meta.status) && !needsNewYes(r)),
    since, releases: listReleases(root, project).filter((r) => r.result !== 'failed'),
  };
}

function isLive(f, req, stage) {
  const { id } = req.meta;
  const holds = f.releases.filter((rel) => inStage(rel, stage) && rel.reqs.includes(id) && rel.at >= (f.since.get(id) ?? ''));
  const on = reportsOf(req, f.reports);
  return on.length ? on.every((n) => holds.some((rel) => rel.reports.some((x) => lc(x) === lc(n)))) : holds.length > 0;
}

// Is this request part of a publish of these reports? One that names no report counts when every report goes out.
function onReports(f, req, names) {
  const on = reportsOf(req, f.reports);
  const has = (n) => names.some((x) => lc(x) === lc(n));
  return on.length ? on.some(has) : f.reports.every((r) => has(r.name));
}

function findStage(root, project, name) {
  const { stages, error } = readPublish(root, project);
  if (error) throw new Error(error);
  if (!stages.length) throw new Error('no stages yet: run pbi release setup first');
  const i = name ? stages.findIndex((s) => lc(s.name) === lc(name)) : stages.length === 1 ? 0 : -1;
  if (i < 0) throw new Error(`${name ? `no such stage: ${name}` : 'which stage?'} (stages: ${stages.map((s) => s.name).join(', ')})`);
  return { stage: stages[i], before: stages[i - 1] };
}

// Names as the folders spell them. A project that only has a .pbix has no folders to check against, so any name goes.
function namesOf(project, reports, wanted) {
  const list = (wanted ?? []).map((n) => oneLine(n, 'the report name')).filter(Boolean);
  if (!list.length && reports.length === 1) return [reports[0].name];
  if (!list.length) throw new Error(`which report? (${reports.map((r) => r.name).join(', ') || 'give it a name'})`);
  return [...new Set(list.map((n) => {
    const hit = reports.find((r) => lc(r.name) === lc(n));
    if (!hit && reports.length) throw new Error(`no such report: ${n} (reports in ${project}: ${reports.map((r) => r.name).join(', ')})`);
    return hit?.name ?? n;
  }))];
}

// A fingerprint of an item folder. Local caches (.pbi) and line endings do not change it.
function folderHash(dir) {
  const hash = createHash('sha256');
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => join(e.parentPath ?? e.path, e.name)).map((f) => [f.slice(dir.length + 1).replace(/\\/g, '/'), f])
    .filter(([rel]) => !/(^|\/)\.pbi\//.test(rel)).sort(([a], [b]) => (a < b ? -1 : 1));
  for (const [rel, f] of files) hash.update(`${rel}\0${readFileSync(f, 'latin1').replace(/\r\n/g, '\n')}\0`);
  return hash.digest('hex').slice(0, 16);
}

function gitCommit(dir) {
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim();
  try { return `${git('rev-parse', '--short', 'HEAD')}${git('status', '--porcelain', '--', '.') ? ' with uncommitted changes' : ''}`; } catch { return ''; }
}

/**
 * Records a publish that already happened (or failed). Without reqs: the finished work on those reports that the stage
 * does not have yet; through a pipeline only what the stage before it has, since that is what a pipeline copies.
 */
export function addRelease(root, o) {
  const project = resolveProject(root, o.project);
  return withProjectLock(root, project, () => {
    const { stage, before } = findStage(root, project, o.stage);
    const method = o.method ?? 'desktop', result = o.result ?? 'recorded';
    if (!METHODS.includes(method)) throw new Error(`invalid method: ${method} (valid: ${METHODS.join(', ')})`);
    if (!RESULTS.includes(result)) throw new Error(`invalid result: ${result} (valid: ${RESULTS.join(', ')})`);
    if (method === 'pipeline' && !before) throw new Error(`${stage.name} is the first stage: a pipeline has nothing to copy into it`);
    const note = oneLine(o.note, 'the note');
    const f = facts(root, project);
    const names = namesOf(project, f.reports, o.reports);
    for (const id of o.reqs ?? []) {
      const r = f.all.find((x) => x.meta.id === id);
      if (!r) throw new Error(`no such requirement: ${id}`);
      const on = reportsOf(r, f.reports);
      if (on.length && !on.some((n) => names.includes(n))) throw new Error(`${id} is about ${on.join(', ')}, not ${names.join(', ')}`);
    }
    const reqs = o.reqs ?? f.done.filter((r) => onReports(f, r, names) && !isLive(f, r, stage) && (method !== 'pipeline' || isLive(f, r, before))).map((r) => r.meta.id);
    // A pipeline copies what the stage before it holds, which may not be what is on disk now.
    const onDisk = method === 'pipeline' ? [] : f.reports.filter((r) => names.includes(r.name));
    const paths = [...new Set(onDisk.flatMap((r) => [r.path, r.model]))].filter((p) => p && existsSync(join(projectDir(root, project), p)));
    const items = paths.map((p) => `${p} ${folderHash(join(projectDir(root, project), p))}`);
    const dir = releaseDir(root, project);
    const commit = method === 'pipeline' ? '' : gitCommit(projectDir(root, project));
    const id = allocateId(dir, 'REL');
    const meta = { id, recorded: new Date().toISOString(), date: today(), stage: stage.name, workspace: stage.workspace, workspace_id: stage.workspaceId, reports: JSON.stringify(names),
      reqs: JSON.stringify(reqs), items: JSON.stringify(items), commit, method, result, note };
    writeAtomic(join(dir, `${id}.md`), `---\n${Object.entries(meta).map(([k, v]) => `${k}: ${v}`.trimEnd()).join('\n')}\n---\n# ${id}: ${names.join(', ')} to ${stage.name}\n\nWritten by pbi release add. It says what was published, not what the workspace holds now.\n`);
    appendEvent(reqDir(root, project), { req_id: id, type: 'release', field: stage.name, old: '', new: names.join(', '), reason: [method, result, reqs.join(', ')].filter(Boolean).join('; '),
      source: o.source ?? 'chat', session: o.session ?? process.env.PBI_SESSION ?? '', actor: o.actor ?? 'agent' });
    return { id, project, stage: stage.name, reports: names, reqs, result };
  });
}

/**
 * What is where. at[stage].state: recorded (the last good publish), failed (never a good one), unknown (nothing recorded).
 * failed holds the date of a failure after the last good publish: the older version is still the live one.
 * goesTo[id]: for finished work, the stage it goes to next (the one after the furthest it reached), '' once the last stage has it.
 */
export function stageState(root, project) {
  const { stages, error } = readPublish(root, project);
  if (!stages.length) return { stages, error, reports: [], waiting: {}, goesTo: {}, history: [] };
  const history = listReleases(root, project).reverse();
  const f = facts(root, project);
  const names = new Map([...f.reports.map((r) => r.name), ...history.flatMap((h) => h.reports)].map((n) => [lc(n), n]).reverse());
  const cell = (name, stage) => {
    const mine = history.filter((h) => inStage(h, stage) && h.reports.some((x) => lc(x) === lc(name)));
    const good = mine.find((h) => h.result !== 'failed');
    const failed = mine[0]?.result === 'failed' ? mine[0].date : '';
    const last = good ?? mine[0];
    return last ? { state: good ? 'recorded' : 'failed', date: last.date, id: last.id, method: last.method, failed } : { state: 'unknown', date: '', id: '', method: '', failed: '' };
  };
  const waiting = Object.fromEntries(stages.map((s) => {
    const ids = new Set(f.done.filter((r) => !isLive(f, r, s)).map((r) => r.meta.id));
    // Work done on a request that is itself waiting is not listed twice.
    for (const [parent, parts] of f.work) if (ids.has(parent)) for (const w of parts) ids.delete(w.meta.id);
    return [s.name, [...ids]];
  }));
  const goesTo = Object.fromEntries(f.done.map((r) => [r.meta.id, stages[stages.findLastIndex((s) => isLive(f, r, s)) + 1]?.name ?? '']));
  return {
    stages, error, waiting, goesTo, history,
    reports: [...names.values()].sort((a, b) => a.localeCompare(b)).map((name) => ({ name, at: Object.fromEntries(stages.map((s) => [s.name, cell(name, s)])) })),
  };
}

// Text parameters of a model: expression Server = "dev-sql" meta [IsParameterQuery=true, ...]
function parameters(dir) {
  const out = new Map();
  const file = join(dir, 'definition', 'expressions.tmdl');
  for (const m of readText(file).matchAll(/^expression\s+('(?:[^']|'')+'|[^\s=]+)\s*=\s*"((?:[^"]|"")*)"\s*meta\s*\[[^\]]*IsParameterQuery\s*=\s*true/gim)) out.set(lc(unquote(m[1])), m[2].replace(/""/g, '"'));
  return out;
}

/** Before a publish. It reads files only: it cannot see what is in the workspace. */
export function checkRelease(root, o) {
  const project = resolveProject(root, o.project);
  const { stage, before } = findStage(root, project, o.stage);
  const f = facts(root, project);
  const names = namesOf(project, f.reports, o.reports);
  const dir = projectDir(root, project);
  const blockers = [], warnings = [];
  const mine = f.reports.filter((r) => names.includes(r.name));
  if (!mine.length) warnings.push('no report folder (PBIP) in this project: fields, the model and other reports were not checked');
  for (const r of mine) {
    const broken = brokenFields(root, project, r);
    if (!broken) warnings.push(`${r.name} reads a model that is not in this folder as TMDL: its fields were not checked`);
    else if (!r.model) warnings.push(`${r.name} reads a published model: its fields were checked against the copy in ${r.copy}`);
    // The published model may be newer than the copy, so only a model bound by path makes a missing field certain.
    for (const b of broken ?? []) (r.model ? blockers : warnings).push(`${r.name}, ${b.page}: ${b.field} is not in ${r.model ? 'the model' : 'the copy of the model here'}`);
  }
  for (const model of new Set(mine.map((r) => r.model).filter((m) => m && existsSync(join(dir, m))))) {
    for (const x of auditProject(join(dir, model)).findings.filter((x) => x.severity === 'error')) warnings.push(`${x.subject}: ${x.message}`);
    const shared = [...new Set(mine.filter((r) => r.model === model).flatMap((r) => siblings(f.reports, r.name)))].filter((n) => !names.includes(n));
    if (shared.length) warnings.push(`${shared.join(', ')} ${shared.length === 1 ? 'reads' : 'read'} the same model and will change too`);
    const params = parameters(join(dir, model));
    for (const [k, want] of Object.entries(stage.settings)) {
      if (!params.has(lc(k))) warnings.push(`${stage.name} needs ${k} = ${want}, but the model has no text parameter called ${k}`);
      else if (params.get(lc(k)) !== want) warnings.push(`${stage.name} needs ${k} = ${want}, but the model says ${params.get(lc(k)) || '(empty)'}`);
    }
  }
  const here = f.all.filter((r) => onReports(f, r, names));
  const ids = (list) => list.map((r) => r.meta.id).join(', ');
  const say = (list, text) => { if (list.length) warnings.push(`${ids(list)}: ${text}`); };
  say(here.filter((r) => !PROOF_DUE.has(r.meta.status) && !NOT_STARTED.has(r.meta.status) && !['Approved', 'Deprecated'].includes(r.meta.status)), 'started but not finished; it may be half done in the files');
  say(here.filter((r) => PROOF_DUE.has(r.meta.status) && needsNewYes(r)), 'changed after the yes and needs a new one');
  const out = f.done.filter((r) => onReports(f, r, names) && !isLive(f, r, stage));
  say(out.filter((r) => r.meta.status === 'Implemented'), 'not tested yet');
  if (before) say(out.filter((r) => !isLive(f, r, before)), `not in ${before.name} yet`);
  if (f.reports.length > 1) say(f.done.filter((r) => !reportsOf(r, f.reports).length && !isLive(f, r, stage)), 'does not say which report it is about (pbi req report)');
  return { ok: !blockers.length, stage: stage.name, reports: names, blockers, warnings, reqs: out.map((r) => r.meta.id) };
}

/** Text for the client: what changed in one release, in their words. No ids, stages, settings or internal work. */
export function releaseNotes(root, { project, id }) {
  const p = resolveProject(root, project);
  const good = listReleases(root, p).filter((r) => r.result !== 'failed' && r.method !== 'baseline');
  const rel = id ? listReleases(root, p).find((r) => r.id === id) : good.at(-1);
  if (!rel) throw new Error(id ? `no such release: ${id}` : 'no release to write about yet');
  if (rel.result === 'failed') throw new Error(`${rel.id} failed: there is nothing to tell the client`);
  const { all, work } = facts(root, p);
  const titles = all.filter((r) => rel.reqs.includes(r.meta.id) && seenByClient(r, work)).map((r) => r.meta.title);
  return `# ${rel.reports.join(', ')}: what changed\n\nPublished on ${rel.date}.\n\n${titles.length ? titles.map((t) => `- ${t}`).join('\n') : 'No visible changes: maintenance only.'}\n`;
}

/** Marks a stage as already holding the reports, so work finished before the setup does not show as waiting. */
export function recordBaseline(root, project, stageNames) {
  const p = resolveProject(root, project);
  return stageNames.map((stage) => {
    const f = facts(root, p);
    const reports = f.reports.length ? f.reports.map((r) => r.name) : [p];
    return addRelease(root, { project: p, stage, reports, method: 'baseline', reqs: f.done.map((r) => r.meta.id), note: 'already there when the stages were set up' });
  });
}
