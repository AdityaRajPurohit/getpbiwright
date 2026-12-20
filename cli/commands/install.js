import { findWorkspace } from '../lib/workspace.js';
import { installAgent, agentIds } from '../lib/install.js';
import { installSkills } from '../lib/claude-plugins.js';

export default function run(args, ctx) {
  const i = args.indexOf('--agent');
  const id = i === -1 ? undefined : args[i + 1]?.toLowerCase();
  if (!id) { ctx.err(`usage: pbi install --agent <${[...agentIds(), 'all'].join('|')}>\n`); return 2; }
  const root = findWorkspace(ctx.cwd);
  if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
  let code = 0;
  for (const a of id === 'all' ? agentIds().filter((x) => x !== 'claude' && x !== 'claude-md') : [id]) {
    try {
      const r = installAgent(root, a);
      for (const p of r.written) ctx.out(`wrote ${p}\n`);
      if (r.printed) ctx.out(`${a}:\n${r.printed}\n`);
    } catch (e) {
      if (id !== 'all') { ctx.err(e.message + '\n'); return /^unknown agent/.test(e.message) ? 2 : 1; }
      ctx.err(`error ${a}: ${e.message}\n`);
      code = 1;
    }
  }
  if ((id === 'claude' || id === 'claude-md') && !args.includes('--no-skills')) {
    const s = installSkills(ctx.run);
    (s.ok ? ctx.out : ctx.err)(`skills: ${s.message}\n`);
  }
  return code;
}
