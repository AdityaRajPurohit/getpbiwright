import { findWorkspace } from '../lib/workspace.js';
import { resolveProject, splitList } from '../lib/req.js';
import { parseArgs, UsageError } from './req.js';
import { readPublish, savePublish, addRelease, checkRelease, recordBaseline, releaseNotes, stageState } from '../lib/release.js';

export const USAGE = `usage: pbi release <command> [--project P]
  setup  --stage "Dev=<workspace>" [--stage "Prod=<workspace>"]... [--id "Dev=<workspace ID>"]... [--setting "Dev.Server=<value>"]... [--live Dev,Prod]
         (stages in order, any names; one is enough. --live: these already hold the reports. No flags: show the stages)
  check  --stage S [--report R]...   what to look at before publishing (exit 1 when something is broken)
  add    --stage S [--report R]... [--reqs REQ-x,REQ-y] [--method desktop|pipeline|agent] [--failed] [--note N]
         (records a publish that happened; it never publishes. Without --reqs: the finished work that stage does not have yet)
  notes  [REL-id]                    what changed, in words for the client
  list   [--json]                    what is where, and what is waiting
common: --session ID --actor NAME
`;

const COMMON = ['project', 'session', 'actor'];
const SPEC = {
  setup: { values: [...COMMON, 'live'], multi: ['stage', 'id', 'setting'] },
  check: { values: [...COMMON, 'stage'], multi: ['report'] },
  add: { values: [...COMMON, 'stage', 'reqs', 'method', 'note'], multi: ['report'], bools: ['failed'] },
  notes: { values: COMMON },
  list: { values: COMMON, bools: ['json'] },
};

const lc = (s) => s.toLowerCase();
const pair = (text, flag) => {
  const at = text.indexOf('=');
  if (at < 1) throw new UsageError(`--${flag} needs name=value, got: ${text}`);
  return [text.slice(0, at).trim(), text.slice(at + 1).trim()];
};

function setup(root, project, f) {
  const now = readPublish(root, project).stages;
  // A stage named again keeps its ID and settings, unless it now points at another workspace.
  const stages = f.stage ? f.stage.map((s) => {
    const [name, workspace] = pair(s, 'stage');
    const old = now.find((x) => lc(x.name) === lc(name));
    return old && lc(old.workspace) === lc(workspace) ? { ...old, name, workspace } : { name, workspace };
  }) : now.map((s) => ({ ...s }));
  const at = (name) => {
    const s = stages.find((x) => lc(x.name) === lc(name));
    if (!s) throw new Error(`no such stage: ${name} (stages: ${stages.map((x) => x.name).join(', ') || 'none'})`);
    return s;
  };
  for (const x of f.id ?? []) { const [name, id] = pair(x, 'id'); at(name).workspaceId = id; }
  for (const x of f.setting ?? []) {
    const [left, value] = pair(x, 'setting');
    // The longest stage name that fits: both a stage and a setting may hold a dot.
    const s = stages.filter((y) => lc(left).startsWith(`${lc(y.name)}.`)).sort((a, b) => b.name.length - a.name.length)[0];
    if (!s) throw new UsageError(`--setting needs "<stage>.<name>=<value>" with a stage that exists, got: ${x}`);
    s.settings = { ...s.settings, [left.slice(s.name.length + 1)]: value };
  }
  const live = splitList(f.live).map((n) => at(n).name);
  const saved = f.stage || f.id || f.setting ? savePublish(root, project, { stages }) : now;
  return { stages: saved, baselines: live.length ? recordBaseline(root, project, live) : [] };
}

const day = (c) => (c.state === 'unknown' ? 'nothing recorded' : c.state === 'failed' ? `failed ${c.date}` : `${c.method === 'baseline' ? 'already there' : 'recorded'} ${c.date}${c.failed ? `, a later try failed ${c.failed}` : ''}`);

export default function run(args, ctx) {
  const [sub, ...rest] = args;
  if (!Object.hasOwn(SPEC, sub ?? '')) { ctx.err(USAGE); return 2; }
  const root = findWorkspace(ctx.cwd);
  if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
  try {
    const { flags: f, pos } = parseArgs(rest, SPEC[sub]);
    if (pos.length > (sub === 'notes' ? 1 : 0)) throw new UsageError(`not expected here: ${pos.join(' ')} (a name with spaces needs quotes)`);
    const project = resolveProject(root, f.project);
    const base = { project, session: f.session, actor: f.actor };
    if (sub !== 'setup') {
      const { stages, error } = readPublish(root, project);
      if (error) throw new Error(error);
      if (!stages.length && sub === 'list') { ctx.out(`${project} has no publish stages. That is fine; to track where reports are published: pbi release setup --stage "Live=<workspace>"\n`); return 0; }
    }
    if (sub === 'setup') {
      const { error } = readPublish(root, project);
      if (error) throw new Error(`${error}. Correct or delete the file, then try again`);
      const r = setup(root, project, f);
      if (!r.stages.length) { ctx.out(`${project} has no publish stages\n${USAGE}`); return 0; }
      for (const s of r.stages) ctx.out(`${s.name}: ${s.workspace}${s.workspaceId ? ` (${s.workspaceId})` : ' (no workspace ID yet: --id)'}${Object.entries(s.settings).map(([k, v]) => `, ${k} = ${v}`).join('')}\n`);
      for (const b of r.baselines) ctx.out(`${b.id}: ${b.reports.join(', ')} already in ${b.stage}\n`);
      const { waiting, history } = stageState(root, project);
      const old = Math.max(...Object.values(waiting).map((w) => w.length));
      if (!history.length && old) ctx.out(`${old} finished requests show as waiting. If a stage already has them: pbi release setup --live "${r.stages.at(-1).name}"\n`);
    } else if (sub === 'check') {
      const r = checkRelease(root, { ...base, stage: f.stage, reports: f.report });
      ctx.out(`${r.reports.join(', ')} to ${r.stage}\n`);
      for (const b of r.blockers) ctx.out(`broken: ${b}\n`);
      for (const w of r.warnings) ctx.out(`look at: ${w}\n`);
      ctx.out(`goes out with it: ${r.reqs.join(', ') || 'no finished requests'}\n${r.ok ? 'nothing broken found in the files' : `${r.blockers.length} broken: fix before publishing`}\n`);
      return r.ok ? 0 : 1;
    } else if (sub === 'add') {
      const r = addRelease(root, { ...base, stage: f.stage, reports: f.report, method: f.method, note: f.note, result: f.failed ? 'failed' : 'recorded',
        ...(f.reqs !== undefined ? { reqs: splitList(f.reqs) } : {}) });
      ctx.out(`${r.result === 'failed' ? 'recorded a failed publish' : 'recorded'} ${r.id}: ${r.reports.join(', ')} to ${r.stage}${r.reqs.length ? ` (${r.reqs.join(', ')})` : ''}\n`);
    } else if (sub === 'notes') ctx.out(releaseNotes(root, { project, id: pos[0] }));
    else {
      const s = stageState(root, project);
      if (f.json) { ctx.out(`${JSON.stringify(s)}\n`); return 0; }
      for (const r of s.reports) ctx.out(`${r.name}: ${s.stages.map((x) => `${x.name} ${day(r.at[x.name])}`).join(' · ')}\n`);
      // Each item once, under the stage it goes to next, as on the board.
      for (const x of s.stages) ctx.out(`waiting for ${x.name}: ${s.waiting[s.stages.at(-1).name].filter((id) => s.goesTo[id] === x.name).join(', ') || 'nothing'}\n`);
    }
  } catch (e) {
    if (e instanceof UsageError) { ctx.err(`${e.message}\n${USAGE}`); return 2; }
    throw e;
  }
  return 0;
}
