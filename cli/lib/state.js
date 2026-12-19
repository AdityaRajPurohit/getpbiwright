import { join } from 'node:path';
import { readFileSync, renameSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { writeJson } from './fsutil.js';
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

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const BUSY = new Set(['EPERM', 'EACCES', 'EBUSY']);

// Atomic write (tmp + rename) so a concurrent reader never sees a truncated file.
function save(root, state) {
  const tmp = `${file(root)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeJson(tmp, state);
    for (let i = 0; ; i++) {
      try { renameSync(tmp, file(root)); return; } catch (e) {
        // Windows: another process holds the target briefly; retry before giving up.
        if (!BUSY.has(e.code) || i >= 4) throw e;
        sleep(5 + Math.floor(Math.random() * 15));
      }
    }
  } catch {
    try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
    writeJson(file(root), state);
  }
}

const cap = (sessions) =>
  Object.fromEntries(Object.entries(sessions).sort((a, b) => (b[1]?.startedMs ?? 0) - (a[1]?.startedMs ?? 0)).slice(0, MAX_SESSIONS));

// Always writes: it supplies the level itself, and it is the way to heal a corrupt file.
export function setLevel(root, level) {
  const s = load(root) ?? {};
  save(root, { ...s, level, sessions: sessionsOf(s) });
}

// Returns false (and saves nothing) when the state file is unreadable: the level is precious.
export function startSession(root, id, nowMs) {
  const s = load(root);
  if (!s) return false;
  const sessions = sessionsOf(s);
  // SessionStart refires with the same id on compact/resume: keep the existing entry.
  save(root, { ...s, sessions: cap({ ...sessions, [id]: sessions[id] ?? { startedMs: nowMs, nudged: false } }) });
  return true;
}

export const getSession = (root, id) => sessionsOf(load(root))[id];

export function markNudged(root, id) {
  const s = load(root);
  if (!s) return false;
  const sessions = sessionsOf(s);
  save(root, { ...s, sessions: cap({ ...sessions, [id]: { ...sessions[id], startedMs: sessions[id]?.startedMs ?? Date.now(), nudged: true } }) });
  return true;
}

// Merges fields into one session entry; false (nothing saved) when the state file is unreadable.
export function updateSession(root, id, patch) {
  const s = load(root);
  if (!s) return false;
  const sessions = sessionsOf(s);
  save(root, { ...s, sessions: cap({ ...sessions, [id]: { nudged: false, ...sessions[id], startedMs: sessions[id]?.startedMs ?? Date.now(), ...patch } }) });
  return true;
}
