import { isAbsolute, resolve, join } from 'node:path';
import { findWorkspace } from '../lib/workspace.js';
import { addFact, touchFact, buildIndex, findFacts, staleFacts, promoteDraft } from '../lib/kb.js';

const USAGE = {
  add: 'usage: pbi kb add --type T --subject S --source SRC [--project P] -- <body text>\n',
  find: 'usage: pbi kb find <term>\n',
  touch: 'usage: pbi kb touch <file>\n',
  promote: 'usage: pbi kb promote <file>\n',
};

// Errors thrown here are printed by cli/pbi.js as `error: <message>` (exit 1).
export default function run(args, ctx) {
  const [sub, ...rest] = args;
  if (!['add', 'find', 'index', 'stale', 'touch', 'promote'].includes(sub)) {
    ctx.err('usage: pbi kb add|find|index|stale|touch|promote\n');
    return 2;
  }
  const root = findWorkspace(ctx.cwd);
  if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
  if (sub === 'add') {
    // Flags first, then the body: after `--`, or (PowerShell drops `--`) from the first non-flag token.
    const flags = {};
    let i = 0;
    for (; i < rest.length && rest[i].startsWith('--'); i += 2) {
      if (rest[i] === '--') break;
      const v = rest[i + 1];
      if (!['--type', '--subject', '--source', '--project'].includes(rest[i]) || v === undefined || v.startsWith('--')) {
        ctx.err(USAGE.add);
        return 2;
      }
      flags[rest[i].slice(2)] = v;
    }
    const body = rest.slice(rest[i] === '--' ? i + 1 : i).join(' ');
    if (!flags.type || !flags.subject || !flags.source || !body.trim()) { ctx.err(USAGE.add); return 2; }
    const r = addFact(root, { ...flags, body });
    ctx.out(r.status === 'created' ? `created ${r.file}\n` : `exists ${r.file}; run: pbi kb touch ${r.file}\n`);
  } else if (sub === 'index') {
    ctx.out(buildIndex(root));
  } else if (sub === 'stale') {
    for (const f of staleFacts(root)) ctx.out(f + '\n');
  } else {
    if (!rest[0]) { ctx.err(USAGE[sub]); return 2; }
    if (sub === 'find') for (const l of findFacts(root, rest.join(' '))) ctx.out(l + '\n');
    else if (sub === 'touch') {
      touchFact(/[\\/]/.test(rest[0]) ? (isAbsolute(rest[0]) ? rest[0] : resolve(ctx.cwd, rest[0])) : join(root, 'kb', 'facts', rest[0]));
      ctx.out(`touched ${rest[0]}\n`);
    } else ctx.out(promoteDraft(root, rest[0]));
  }
  return 0;
}
