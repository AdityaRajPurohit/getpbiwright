import { findWorkspace } from '../lib/workspace.js';
import { installAgent, agentIds } from '../lib/install.js';

export default function run(args, ctx) {
  const i = args.indexOf('--agent');
  const id = i === -1 ? undefined : args[i + 1];
  if (!id) { ctx.err(`usage: pbi install --agent <${[...agentIds(), 'all'].join('|')}>\n`); return 2; }
  const root = findWorkspace(ctx.cwd);
  if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
  try {
    for (const a of id === 'all' ? agentIds().filter((x) => x !== 'claude') : [id]) {
      const r = installAgent(root, a);
      for (const p of r.written) ctx.out(`wrote ${p}\n`);
      if (r.printed) ctx.out(`${a}:\n${r.printed}\n`);
    }
    return 0;
  } catch (e) {
    ctx.err(e.message + '\n');
    return /^unknown agent/.test(e.message) ? 2 : 1;
  }
}
