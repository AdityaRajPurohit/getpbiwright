import { homedir } from 'node:os';
import { findWorkspace } from '../lib/workspace.js';
import { installAgent, agentIds } from '../lib/install.js';
import { installSkills, installMainPlugin, removeOtherCopies } from '../lib/claude-plugins.js';
import { pluginInstalled } from '../lib/doctor.js';
import { organizeHint } from '../lib/organize.js';

export default function run(args, ctx) {
  const i = args.indexOf('--agent');
  const id = i === -1 ? undefined : args[i + 1]?.toLowerCase();
  if (!id) { ctx.err(`usage: pbi install --agent <${[...agentIds(), 'all'].join('|')}>\n`); return 2; }
  const root = findWorkspace(ctx.cwd);
  if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
  // Claude routes: install Microsoft's skills first. That plugin ships its own powerbi-modeling MCP server,
  // so we leave ours out of .mcp.json to avoid two copies of the same tools.
  let skipServers = [];
  // The claude route is the full plugin: rules hook, slash commands and band. Without the CLI it prints the manual lines.
  if (id === 'claude') {
    const m = installMainPlugin(ctx.run, root, ctx.home ?? homedir());
    (m.ok ? ctx.out : ctx.err)(`plugin: ${m.message}\n`);
  }
  if ((id === 'claude' || id === 'claude-md') && !args.includes('--no-skills')) {
    const s = installSkills(ctx.run);
    (s.ok ? ctx.out : ctx.err)(`skills: ${s.message}\n`);
    if (s.ok) for (const n of removeOtherCopies(ctx.run ?? undefined, ctx.home ?? homedir(), root)) ctx.out(`skills: ${n}\n`);
    if (s.ok || pluginInstalled(ctx.home ?? homedir(), root)) skipServers = ['powerbi-modeling'];
  }
  let code = 0;
  for (const a of id === 'all' ? agentIds().filter((x) => x !== 'claude' && x !== 'claude-md') : [id]) {
    try {
      const r = installAgent(root, a, { skipServers });
      for (const p of r.written) ctx.out(`wrote ${p}\n`);
      if (r.printed) ctx.out(`${a}:\n${r.printed}\n`);
    } catch (e) {
      if (id !== 'all') { ctx.err(e.message + '\n'); return /^unknown agent/.test(e.message) ? 2 : 1; }
      ctx.err(`error ${a}: ${e.message}\n`);
      code = 1;
    }
  }
  if (id === 'claude-md') ctx.out('plugin: the band, slash commands and hooks need the plugin. Run: pbi install --agent claude\n');
  const hint = organizeHint(root);
  if (hint) ctx.out(`${hint}\n`);
  return code;
}
