// Where the reports of a project are published. projects/<P>/publish.json is optional and lists the stages in order
// (Dev, Test, Prod, any names, or one workspace). It names workspaces; it never holds a credential.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readText, writeAtomic } from './fsutil.js';
import { projectDir, assertNoSecret, withProjectLock } from './req.js';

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
