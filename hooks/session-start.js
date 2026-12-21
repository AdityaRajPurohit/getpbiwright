import { readFileSync } from 'node:fs';
import { hook, context } from './lib.js';
import { getLevel, startSession } from '../cli/lib/state.js';
import { listFacts } from '../cli/lib/kb.js';
import { reqSummary, savedStates } from '../cli/lib/req.js';

hook(({ input, root }) => {
  const level = getLevel(root);
  if (level === 'off') return;
  try { if (input.session_id) startSession(root, input.session_id, Date.now()); } catch { /* state failure must not block the rules */ }
  const rules = readFileSync(new URL('../rules/getpbiwright.md', import.meta.url), 'utf8');
  let req = '';
  try { const r = reqSummary(root); req = ` Requirements: ${r.total} (${r.open} open).`; } catch { /* a bad REQ file must not block the rules */ }
  // Saved state is only mentioned; the user says "resume" to load it, so a new session stays small.
  let saved = '';
  try {
    const day = (ms) => new Date(ms).toISOString().slice(0, 10);
    saved = savedStates(root).slice(0, 3).map((x) => `\nSaved state: projects/${x.project}/NOTES.md (saved ${day(x.savedMs)}). If the user says resume, read it and continue from its Next step.`).join('');
  } catch { /* a bad NOTES.md must not block the rules */ }
  const sid = typeof input.session_id === 'string' && /^[\w-]{1,80}$/.test(input.session_id) ? ` Session: ${input.session_id} (pass --session to pbi req).` : '';
  const tail = `\n\nLevel: ${level}. KB: ${listFacts(root).length} facts. Read kb/INDEX.md before building.${req}${sid}${saved}`;
  // Keep the tail intact if the rules ever outgrow the 10,000-char cap.
  return context('SessionStart', rules.slice(0, 9500 - tail.length) + tail);
});
