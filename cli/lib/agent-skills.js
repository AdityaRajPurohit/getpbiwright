// Our skills (pbi-req, pbi-save, ...) for agents that read SKILL.md folders from the workspace.
// Each copy ends with a mark holding the hash of the text above it: a file whose hash still fits is ours to
// replace, one the user edited (or wrote) is never touched.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { AGENTS } from './agents.js';
import { readJson, readText, writeJson, writeText } from './fsutil.js';
import { MARKER } from './workspace.js';

const SOURCE = new URL('../../skills/', import.meta.url);
const MARK = /\n<!-- installed by getpbiwright ([0-9a-f]{12}): edit this file and pbi update leaves it alone -->\n?$/;
const lf = (s) => s.replace(/\r\n/g, '\n');
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);

export const skillNames = () => readdirSync(SOURCE, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const fresh = (name) => {
  const body = lf(readText(new URL(`${name}/SKILL.md`, SOURCE))).replace(/\n*$/, '\n');
  return `${body}\n<!-- installed by getpbiwright ${hash(body)}: edit this file and pbi update leaves it alone -->\n`;
};

// 'missing' | 'current' | 'stale' (ours, older text) | 'theirs' (written or edited by the user)
function stateOf(file, want) {
  if (!existsSync(file)) return 'missing';
  const text = lf(readText(file));
  const mark = MARK.exec(text);
  if (!mark || hash(text.slice(0, mark.index)) !== mark[1]) return 'theirs';
  return text === want ? 'current' : 'stale';
}
const inspect = (root, dir) => skillNames().map((name) => {
  const rel = `${dir}/${name}/SKILL.md`, want = fresh(name);
  return { rel, want, state: stateOf(join(root, rel), want) };
});

// Writes the skills into one agent's folder. Returns { written, kept }.
export function writeSkills(root, dir) {
  const files = inspect(root, dir);
  const todo = files.filter((f) => f.state === 'missing' || f.state === 'stale');
  for (const f of todo) writeText(join(root, f.rel), f.want);
  return { written: todo.map((f) => f.rel), kept: files.filter((f) => f.state === 'theirs').map((f) => f.rel) };
}

// `--no-skills` is remembered in pbi-workspace.json, so pbi update does not bring the skills back.
export function wantSkills(root, want) {
  const file = join(root, MARKER), cur = readJson(file) ?? {};
  if ((cur.skills !== false) === want) return;
  const { skills, ...rest } = cur;
  writeJson(file, want ? rest : { ...rest, skills: false });
}
// An agent we set up before we shipped skills (0.3.x): our rules are there.
const hasRules = (root, a) => {
  const file = join(root, a.rulesPath);
  return existsSync(file) && (a.rulesMode !== 'block' || readText(file).includes('<!-- getpbiwright:start -->'));
};

// Folders pbi update should fill or refresh: an agent with our rules has none of our skills, or an earlier install filled
// differ from this version. Any other folder without our files is not ours.
export function staleSkills(root) {
  if (readJson(join(root, MARKER))?.skills === false) return [];
  const agents = Object.values(AGENTS).filter((a) => a.skills);
  const dirs = [...new Set(agents.map((a) => a.skills))];
  const wanted = new Set(agents.filter((a) => hasRules(root, a)).map((a) => a.skills));
  return dirs.filter((dir) => {
    if (!wanted.has(dir) && !existsSync(join(root, dir))) return false;
    const files = inspect(root, dir);
    if (wanted.has(dir) && files.some((f) => f.state === 'missing')) return true;
    return files.some((f) => f.state === 'stale') || (files.some((f) => f.state === 'current') && files.some((f) => f.state === 'missing'));
  });
}
