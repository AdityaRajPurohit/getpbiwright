import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../cli/pbi.js';
import { initWorkspace, newProject } from '../cli/lib/workspace.js';

// Synthetic workspaces only (public repo).
export const ws = (projects = ['Sales']) => {
  const d = mkdtempSync(join(tmpdir(), 'pbi-req-'));
  initWorkspace(d, { name: 'Demo' });
  for (const p of projects) newProject(d, p);
  return d;
};
export const cli = async (argv, cwd) => {
  let out = '', err = '';
  const code = await main(argv, { cwd, out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
};
