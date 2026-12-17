import { statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { workDir } from './lib.js';
import { findWorkspace } from '../cli/lib/workspace.js';
import { getLevel, getSession } from '../cli/lib/state.js';
import { listFacts } from '../cli/lib/kb.js';

try {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const dir = workDir(input);
  const root = dir && findWorkspace(dir);
  if (root) {
    const facts = listFacts(root);
    const since = getSession(root, String(input.session_id))?.startedMs ?? Infinity;
    const k = facts.filter((f) => statSync(join(root, 'kb', 'facts', f.file)).mtimeMs >= since).length;
    process.stdout.write(`pbi ${getLevel(root)} · KB ${facts.length} · +${k} this session`);
  }
} catch { /* never break the status line */ }
process.exitCode = 0;
