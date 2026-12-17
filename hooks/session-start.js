import { readFileSync } from 'node:fs';
import { hook, context } from './lib.js';
import { getLevel, startSession } from '../cli/lib/state.js';
import { listFacts } from '../cli/lib/kb.js';

hook(({ input, root }) => {
  const level = getLevel(root);
  if (level === 'off') return;
  try { if (input.session_id) startSession(root, input.session_id, Date.now()); } catch { /* state failure must not block the rules */ }
  const rules = readFileSync(new URL('../rules/getpbiwright.md', import.meta.url), 'utf8');
  const tail = `\n\nLevel: ${level}. KB: ${listFacts(root).length} facts. Read kb/INDEX.md before building.`;
  // Keep the tail intact if the rules ever outgrow the 10,000-char cap.
  return context('SessionStart', rules.slice(0, 9500 - tail.length) + tail);
});
