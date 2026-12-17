import { readFileSync } from 'node:fs';
import { findWorkspace } from '../cli/lib/workspace.js';

// Runs fn({input, root}) for a hook; never throws, never writes to stderr, always exits 0.
export function hook(fn) {
  try {
    let input;
    try { input = JSON.parse(readFileSync(0, 'utf8')); } catch { return; }
    if (!input || typeof input !== 'object') return;
    const root = findWorkspace(input.workspace?.current_dir ?? input.cwd ?? process.cwd());
    if (!root) return;
    const out = fn({ input, root });
    if (out) process.stdout.write(JSON.stringify(out));
  } catch { /* hooks must never break a session */ }
  process.exitCode = 0;
}

export const context = (hookEventName, text) => ({ hookSpecificOutput: { hookEventName, additionalContext: text.slice(0, 9500) } });
