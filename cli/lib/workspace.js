import { readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname, resolve } from 'node:path';
import { readText, readJson, writeText, writeJson } from './fsutil.js';

export const MARKER = 'pbi-workspace.json';
const TEMPLATE_ROOT = fileURLToPath(new URL('../../templates/workspace/', import.meta.url));
const NAMED = new Set(['AGENTS.md', 'CLAUDE.md']);
// npm drops files named .gitignore, so the template stores it without the dot.
const target = (rel) => (rel === 'gitignore' ? '.gitignore' : rel);

// The projects folder as it already exists in any case (Projects/ on a case-sensitive disk), else 'projects'.
export function projectsDirName(root) {
  if (!existsSync(root)) return 'projects';
  const hit = readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name.toLowerCase() === 'projects').map((e) => e.name).sort();
  return hit.includes('projects') ? 'projects' : hit[0] ?? 'projects';
}

export function findWorkspace(startDir) {
  let d = resolve(startDir);
  for (;;) {
    if (existsSync(join(d, MARKER))) return d;
    const up = dirname(d);
    if (up === d) return null;
    d = up;
  }
}

export function readSettings(root) {
  const j = readJson(join(root, MARKER)) ?? {};
  return { name: j.name ?? '', level: j.level ?? 'full', db: j.db ?? null };
}

const files = (base, sub = '') =>
  readdirSync(join(base, sub), { withFileTypes: true }).flatMap((e) => {
    const rel = sub ? `${sub}/${e.name}` : e.name;
    return e.isDirectory() ? files(base, rel) : [rel];
  });

export function initWorkspace(dir, { name }) {
  const created = [], skipped = [];
  const projects = projectsDirName(dir);
  for (const rel of files(TEMPLATE_ROOT)) {
    const out = target(rel).replace(/^projects\//, `${projects}/`);
    const dest = join(dir, out);
    if (existsSync(dest)) { skipped.push(out); continue; }
    if (rel === MARKER) writeJson(dest, { ...JSON.parse(readText(join(TEMPLATE_ROOT, rel))), name });
    else if (NAMED.has(rel)) writeText(dest, readText(join(TEMPLATE_ROOT, rel)).replaceAll('{{name}}', () => name));
    else writeText(dest, readText(join(TEMPLATE_ROOT, rel)));
    created.push(out);
  }
  return { created, skipped };
}

export function newProject(root, name) {
  name = String(name ?? '').trim();
  // A leading _ or . is for templates and hidden folders; Windows drops a trailing dot and reserves CON, NUL, COM1...
  if (!name || /^[._]|\.$|[\/\\:*?"<>|\u0000-\u001f]/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(name))
    throw new Error(`invalid project name: ${name || '(empty)'}`);
  const dest = join(root, projectsDirName(root), name);
  if (existsSync(dest)) throw new Error(`project exists: ${name}`);
  const src = join(TEMPLATE_ROOT, 'projects', '_template');
  for (const rel of files(src)) writeText(join(dest, rel), readText(join(src, rel)));
  return dest;
}
