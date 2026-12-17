import { execSync } from 'node:child_process';
import { homedir } from 'node:os';
import { findWorkspace } from '../lib/workspace.js';
import { doctor } from '../lib/doctor.js';

const exec = (cmd) => {
  try { return execSync(cmd, { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; }
  catch { return null; }
};

export default function run(args, ctx) {
  const rows = doctor({ exec, root: findWorkspace(ctx.cwd), home: homedir() });
  for (const r of rows) ctx.out(`${r.status} ${r.check}: ${r.detail}\n`);
  return rows.some((r) => r.status === 'fail') ? 1 : 0;
}
