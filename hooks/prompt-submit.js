import { hook, context } from './lib.js';
import { getLevel, setLevel } from '../cli/lib/state.js';
import { recallLines } from '../cli/lib/kb.js';

const MODE = /^\s*\/?(getpbiwright:)?pbi(\s+(lite|full|strict|off))?\s*$/i;

hook(({ input, root }) => {
  const prompt = typeof input.prompt === 'string' ? input.prompt : '';
  const m = prompt.match(MODE);
  const level = m ? (m[3] ?? 'full').toLowerCase() : /^\s*(stop pbi|normal mode)\s*$/i.test(prompt) ? 'off' : null;
  if (level) { setLevel(root, level); return context('UserPromptSubmit', `getPbiWright level: ${level}`); }
  if (getLevel(root) === 'off') return;
  const lines = recallLines(root, prompt);
  if (lines.length) return context('UserPromptSubmit', `KB matches:\n${lines.join('\n')}`);
});
