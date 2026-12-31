import { join } from 'node:path';
import { readFileSync, renameSync } from 'node:fs';
import { sleep, withFileLock, writeAtomic } from './fsutil.js';
import { readSettings } from './workspace.js';

export const LEVELS = ['lite', 'full', 'strict', 'off'];
const MAX_SESSIONS = 20;
const file = (root) => join(root, '.getpbiwright', 'state.json');
const UNREADABLE = null; // state exists but is empty/partial/corrupt: callers must not save over it

// null = missing (ENOENT, caller uses {}), undefined = unreadable.
function read(root) {
  let t;
  try { t = readFileSync(file(root), 'utf8').replace(/^\uFEFF/, ''); }
  catch (e) { return e.code === 'ENOENT' ? null : undefined; }
  try {
    const s = JSON.parse(t);
    return s && typeof s === 'object' && !Array.isArray(s) ? s : undefined;
  } catch { return undefined; }
}

// Missing = empty state. Unreadable: retry once (a write may be in progress); if it is still bad,
// move it to state.json.corrupt and start empty so sessions and the nudge work again.
// UNREADABLE only if that rename fails.
function load(root) {
  let s = read(root);
  if (s === undefined) { sleep(50); s = read(root); }
  if (s === undefined) s = read(root); // last look: a writer may have just replaced it
  if (s === undefined) {
    try { renameSync(file(root), `${file(root)}.corrupt`); return {}; } catch { return UNREADABLE; }
  }
  return s ?? {};
}
const sessionsOf = (s) => (s?.sessions && typeof s.sessions === 'object' ? s.sessions : {});

export function getLevel(root) {
  const l = load(root)?.level;
  if (LEVELS.includes(l)) return l;
  try { const d = readSettings(root).level; return LEVELS.includes(d) ? d : 'full'; } catch { return 'full'; }
}

// Atomic, so a concurrent reader never sees a truncated file.
const save = (root, state) => writeAtomic(file(root), JSON.stringify(state, null, 2) + '\n');

const cap = (sessions) =>
  Object.fromEntries(Object.entries(sessions).sort((a, b) => (b[1]?.startedMs ?? 0) - (a[1]?.startedMs ?? 0)).slice(0, MAX_SESSIONS));

// Every read-change-write below runs under one lock, so parallel sessions keep each other's entries and the level.
const locked = (fn) => (root, ...a) => withFileLock(join(root, '.getpbiwright', 'state.lock'), () => fn(root, ...a));

// Always writes: it supplies the level itself, and it is the way to heal a corrupt file.
export const setLevel = locked(function setLevel(root, level) {
  const s = load(root) ?? {};
  save(root, { ...s, level, sessions: sessionsOf(s) });
});

// Returns false (and saves nothing) when the state file is unreadable: the level is precious.
export const startSession = locked(function startSession(root, id, nowMs) {
  const s = load(root);
  if (!s) return false;
  const sessions = sessionsOf(s);
  // SessionStart refires with the same id on compact/resume: keep the existing entry.
  save(root, { ...s, sessions: cap({ ...sessions, [id]: sessions[id] ?? { startedMs: nowMs, nudged: false } }) });
  return true;
});

export const getSession = (root, id) => sessionsOf(load(root))[id];

export const markNudged = locked(function markNudged(root, id) {
  const s = load(root);
  if (!s) return false;
  const sessions = sessionsOf(s);
  save(root, { ...s, sessions: cap({ ...sessions, [id]: { ...sessions[id], startedMs: sessions[id]?.startedMs ?? Date.now(), nudged: true } }) });
  return true;
});

// Merges fields into one session entry; false (nothing saved) when the state file is unreadable.
export const updateSession = locked(function updateSession(root, id, patch) {
  const s = load(root);
  if (!s) return false;
  const sessions = sessionsOf(s);
  save(root, { ...s, sessions: cap({ ...sessions, [id]: { nudged: false, ...sessions[id], startedMs: sessions[id]?.startedMs ?? Date.now(), ...patch } }) });
  return true;
});
