import { join } from 'node:path';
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

export function setLevel(root, level) {
  const s = load(root);
  writeJson(file(root), { ...s, level, sessions: sessionsOf(s) });
}

export function startSession(root, id, nowMs) {
  const s = load(root);
  const sessions = { ...sessionsOf(s), [id]: { startedMs: nowMs, nudged: false } };
  const keep = Object.entries(sessions).sort((a, b) => (b[1]?.startedMs ?? 0) - (a[1]?.startedMs ?? 0)).slice(0, MAX_SESSIONS);
  writeJson(file(root), { ...s, level: getLevel(root), sessions: Object.fromEntries(keep) });
}

export const getSession = (root, id) => sessionsOf(load(root))[id];

export function markNudged(root, id) {
  const s = load(root);
  const sessions = sessionsOf(s);
  writeJson(file(root), { ...s, sessions: { ...sessions, [id]: { startedMs: sessions[id]?.startedMs ?? Date.now(), nudged: true } } });
}
