import { readFileSync } from 'node:fs';
import { hook } from './lib.js';
import { getLevel, getSession, markNudged, updateSession } from '../cli/lib/state.js';
import { captureReport, listProjects } from '../cli/lib/req.js';

// Writes through Microsoft's modeling MCP, in whatever way the agent names the server.
const MODEL_TOOL = /powerbi-modeling.*__\w+_operations$/;
const MODEL_WRITE = /^(create|update|delete|rename|add|move|set)/i;
const norm = (p) => String(p ?? '').replace(/\\/g, '/');
const short = (s) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > 120 ? `${t.slice(0, 119)}…` : t; };

// Reads the transcript; writes only .getpbiwright/state.json (never a REQ file).
hook(({ input, root }) => {
  if (input.stop_hook_active === true || getLevel(root) === 'off') return;
  const id = input.session_id;
  if (!id) return;
  let lines;
  try { lines = readFileSync(input.transcript_path, 'utf8').split('\n'); } catch { return; }
  let sawWork = false, sawFact = false, reqCmds = 0;
  const said = [];
  for (const line of lines) {
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const content = o?.message?.content;
    if (o?.type === 'user' && !o.isMeta) {
      // The user's own text; tool results also arrive as user entries and are skipped.
      // Text the harness injected (system reminders, browser instructions) is not the user's own words.
      const mine = (t) => !/^\s*<(system-reminder|browser_instruction|command-|local-command)/i.test(t);
      if (typeof content === 'string') { if (mine(content)) said.push(content); }
      else if (Array.isArray(content)) for (const c of content) if (c?.type === 'text' && typeof c.text === 'string' && mine(c.text)) said.push(c.text);
      continue;
    }
    if (!Array.isArray(content)) continue;
    for (const c of content) {
      if (c?.type !== 'tool_use') continue;
      if (c.name === 'Bash' || c.name === 'PowerShell') {
        const cmd = String(c.input?.command ?? '');
        if (/\bsqlcmd(\.exe)?"?\s+[-@]/i.test(cmd)) sawWork = true; // also Invoke-Sqlcmd
        if (/\b(pbi|pbi\.js"?|getpbiwright)\s+kb\s+add\b/.test(cmd)) sawFact = true;
        if (/\b(pbi|pbi\.js"?|getpbiwright)\s+req\s+((add|change)\b|import\b.*--apply)/.test(cmd)) reqCmds++;
      } else if (MODEL_TOOL.test(c.name)) {
        if (MODEL_WRITE.test(String((c.input?.request ?? c.input)?.operation ?? ''))) sawWork = true;
      } else if (['Edit', 'Write', 'MultiEdit'].includes(c.name)) {
        const p = norm(c.input?.file_path);
        if (p.toLowerCase().endsWith('.tmdl')) sawWork = true;
        if (c.name === 'Write' && p.includes('kb/facts/')) sawFact = true;
      }
    }
  }
  const out = {};
  // An unsaved nudge would block every Stop: block only when it is remembered.
  if (sawWork && !sawFact && !getSession(root, id)?.nudged && markNudged(root, id)) {
    out.decision = 'block';
    out.reason = 'getPbiWright: this session ran SQL or changed the model but recorded no findings. Run /pbi-wrap, or reply "none" if there is nothing new.';
  }
  // Requirements: remind only (systemMessage, shown to the user), never block, never write a REQ file.
  if (listProjects(root).length) {
    let r;
    try { r = captureReport(root, id, said); } catch { r = null; }
    if (r) {
      const n = r.captured || reqCmds;
      if (n || r.missed.length) {
        const sig = `${n}|${r.missed.length}`;
        if (getSession(root, id)?.reqSig !== sig && updateSession(root, id, { reqSig: sig })) {
          const list = r.missed.slice(0, 5).map((s, i) => `\n  ${i + 1}. "${short(s)}"`).join('');
          out.systemMessage = `getPbiWright: Requirements captured this session: ${n}.`
            + (r.missed.length ? ` Possibly not captured (${r.missed.length}):${list}\nSay "capture these" to get REQ drafts (/pbi-req), or ignore.` : '');
        }
      }
    }
  }
  return Object.keys(out).length ? out : undefined;
});
