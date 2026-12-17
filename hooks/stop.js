import { readFileSync } from 'node:fs';
import { hook } from './lib.js';
import { getLevel, getSession, markNudged } from '../cli/lib/state.js';

const norm = (p) => String(p ?? '').replace(/\\/g, '/');

hook(({ input, root }) => {
  if (input.stop_hook_active === true || getLevel(root) === 'off') return;
  const id = input.session_id;
  if (!id || getSession(root, id)?.nudged) return;
  let lines;
  try { lines = readFileSync(input.transcript_path, 'utf8').split('\n'); } catch { return; }
  let sawWork = false, sawFact = false;
  for (const line of lines) {
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const items = o?.message?.content;
    if (!Array.isArray(items)) continue;
    for (const c of items) {
      if (c?.type !== 'tool_use') continue;
      if (c.name === 'Bash' || c.name === 'PowerShell') {
        const cmd = String(c.input?.command ?? '');
        if (/\bpbi\s+db\b/.test(cmd)) sawWork = true;
        if (/\bpbi\s+kb\s+add\b/.test(cmd)) sawFact = true;
      } else if (['Edit', 'Write', 'MultiEdit'].includes(c.name)) {
        const p = norm(c.input?.file_path);
        if (p.toLowerCase().endsWith('.tmdl')) sawWork = true;
        if (c.name === 'Write' && p.includes('kb/facts/')) sawFact = true;
      }
    }
  }
  if (!sawWork || sawFact) return;
  // An unsaved nudge would block every Stop: block only when it is remembered.
  if (!markNudged(root, id)) return;
  return { decision: 'block', reason: 'getPbiWright: this session ran SQL or changed the model but recorded no findings. Run /pbi-wrap, or reply "none" if there is nothing new.' };
});
