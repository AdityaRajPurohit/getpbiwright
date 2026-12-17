import { join } from 'node:path';
import { renameSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { readJson, writeJson } from './fsutil.js';
import { readSettings } from './workspace.js';

export const LEVELS = ['lite', 'full', 'strict', 'off'];
const MAX_SESSIONS = 20;
const file = (root) => join(root, '.getpbiwright', 'state.json');

function load(root) {
  try {
    const s = readJson(file(root));
    return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  } catch { return {}; } // corrupt state = empty state
}
const sessionsOf = (s) => (s.sessions && typeof s.sessions === 'object' ? s.sessions : {});

export function getLevel(root) {
  const l = load(root).level;
  if (LEVELS.includes(l)) return l;
  try { const d = readSettings(root).level; return LEVELS.includes(d) ? d : 'full'; } catch { return 'full'; }
}

// Atomic write (tmp + rename) so a concurrent reader never sees a truncated file.
function save(root, state) {
  const tmp = `${file(root)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeJson(tmp, state);
    renameSync(tmp, file(root));
  } catch {
    // Windows EPERM when another process holds the file: fall back to a direct write.
    try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
    writeJson(file(root), state);
  }
}

const cap = (sessions) =>
  Object.fromEntries(Object.entries(sessions).sort((a, b) => (b[1]?.startedMs ?? 0) - (a[1]?.startedMs ?? 0)).slice(0, MAX_SESSIONS));

export function setLevel(root, level) {
  const s = load(root);
  save(root, { ...s, level, sessions: sessionsOf(s) });
}

export function startSession(root, id, nowMs) {
  const s = load(root);
  const sessions = sessionsOf(s);
  // SessionStart refires with the same id on compact/resume: keep the existing entry.
  save(root, { ...s, sessions: cap({ ...sessions, [id]: sessions[id] ?? { startedMs: nowMs, nudged: false } }) });
}

export const getSession = (root, id) => sessionsOf(load(root))[id];

export function markNudged(root, id) {
  const s = load(root);
  const sessions = sessionsOf(s);
  save(root, { ...s, sessions: cap({ ...sessions, [id]: { startedMs: sessions[id]?.startedMs ?? Date.now(), nudged: true } }) });
}
