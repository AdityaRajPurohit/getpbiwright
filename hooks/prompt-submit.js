import { hook, context } from './lib.js';
import { getLevel, setLevel } from '../cli/lib/state.js';
import { recallLines } from '../cli/lib/kb.js';
import { looksLikeRequirement, listProjects } from '../cli/lib/req.js';

const MODE = /^\s*\/?(getpbiwright:)?pbi(\s+(lite|full|strict|off))?\s*$/i;

hook(({ input, root }) => {
  const prompt = typeof input.prompt === 'string' ? input.prompt : '';
  const m = prompt.match(MODE);
  if (m && !m[3]) {
    // Bare /pbi: turn on if off, else keep (and never persist) the current level.
    let cur = getLevel(root);
    if (cur === 'off') { cur = 'full'; setLevel(root, cur); }
    return context('UserPromptSubmit', `getPbiWright level: ${cur}`);
  }
  const level = m ? m[3].toLowerCase() : /^\s*(stop pbi|normal mode)\s*$/i.test(prompt) ? 'off' : null;
  if (level) { setLevel(root, level); return context('UserPromptSubmit', `getPbiWright level: ${level}`); }
  if (getLevel(root) === 'off') return;
  const parts = [];
  const lines = recallLines(root, prompt);
  if (lines.length) parts.push(`KB matches:\n${lines.join('\n')}`);
  // Nudge only: the agent proposes a draft and writes after the user confirms.
  if (looksLikeRequirement(prompt) && listProjects(root).length)
    parts.push('getPbiWright: this message may state a requirement or a change. If it does, propose a REQ draft (new / enhances / modifies / conflicts with / supersedes REQ-x, see /pbi-req) and write it only after the user confirms.');
  if (parts.length) return context('UserPromptSubmit', parts.join('\n\n'));
});
