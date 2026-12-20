import { isAbsolute, resolve, join } from 'node:path';
import { findWorkspace } from '../lib/workspace.js';
import { addFact, addSource, formatSources, touchFact, buildIndex, findFacts, staleFacts, promoteDraft } from '../lib/kb.js';
import { runCatalog } from '../lib/catalog.js';

const USAGE = {
  add: 'usage: pbi kb add --type T --subject S --source SRC [--project P] [--system ID] [--evidence E] [--scope S] [--status S] [--owner-role R] -- <body text>\n',
  find: 'usage: pbi kb find <term>\n',
  touch: 'usage: pbi kb touch <file>\n',
  promote: 'usage: pbi kb promote <file>\n',
  source: 'usage: pbi kb source add|list\n',
};

// Errors thrown here are printed by cli/pbi.js as `error: <message>` (exit 1).
export default function run(args, ctx) {
  const [sub, ...rest] = args;
  if (sub === 'source') {
    const [action, ...sourceArgs] = rest;
    const root = findWorkspace(ctx.cwd);
    if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
    if (action === 'list') { for (const line of formatSources(root)) ctx.out(`${line}\n`); return 0; }
    if (action !== 'add') { ctx.err(USAGE.source); return 2; }
    const flags = {}; let i = 0;
    for (; i < sourceArgs.length && sourceArgs[i].startsWith('--') && sourceArgs[i] !== '--'; i += 2) {
      const key = sourceArgs[i], val = sourceArgs[i + 1];
      if (!['--id', '--kind', '--name', '--used-by', '--refresh', '--owner-role'].includes(key) || !val || val.startsWith('--')) { ctx.err('usage: pbi kb source add --id ID --kind K --name N [--used-by U] [--refresh R] [--owner-role R] [-- notes]\n'); return 2; }
      const field = key === '--owner-role' ? 'owner_role' : key === '--used-by' ? 'used_by' : key.slice(2);
      flags[field] = val;
    }
    const notes = sourceArgs[i] === '--' ? sourceArgs.slice(i + 1).join(' ') : sourceArgs.slice(i).join(' ');
    ctx.out(`created ${addSource(root, { ...flags, notes })}\n`); return 0;
  }
  if (!['add', 'find', 'index', 'stale', 'touch', 'promote', 'catalog'].includes(sub)) {
    ctx.err('usage: pbi kb add|source|find|index|stale|touch|promote|catalog\n');
    return 2;
  }
  const root = findWorkspace(ctx.cwd);
  if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
  if (sub === 'catalog') {
    const code = runCatalog(root, rest, ctx);
    buildIndex(root);
    return code;
  }
  if (sub === 'add') {
    // Flags first, then the body: after `--`, or (PowerShell drops `--`) from the first non-flag token.
    const flags = {};
    let i = 0;
    for (; i < rest.length && rest[i].startsWith('--'); i += 2) {
      if (rest[i] === '--') break;
      const v = rest[i + 1];
      if (!['--type', '--subject', '--source', '--project', '--system', '--evidence', '--scope', '--status', '--owner-role'].includes(rest[i]) || v === undefined || v.startsWith('--')) {
        ctx.err(USAGE.add);
        return 2;
      }
      const field = rest[i] === '--owner-role' ? 'owner_role' : rest[i].slice(2);
      flags[field] = v;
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
