import { readFileSync } from 'node:fs';
import { findWorkspace } from '../cli/lib/workspace.js';

// Plain-object input with a string cwd, else null: never fall back to process.cwd().
export function workDir(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const d = input.workspace?.current_dir ?? input.cwd;
  return typeof d === 'string' && d ? d : null;
}

// Runs fn({input, root}) for a hook; never throws, never writes to stderr, always exits 0.
export function hook(fn) {
  try {
    let input;
    try { input = JSON.parse(readFileSync(0, 'utf8')); } catch { return; }
    const dir = workDir(input);
    if (!dir) return;
    const root = findWorkspace(dir);
    if (!root) return;
    const out = fn({ input, root });
    if (out) process.stdout.write(JSON.stringify(out));
  } catch { /* hooks must never break a session */ }
  process.exitCode = 0;
}

export const context = (hookEventName, text) => ({ hookSpecificOutput: { hookEventName, additionalContext: text.slice(0, 9500) } });
