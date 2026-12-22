import { homedir } from 'node:os';
import { findWorkspace } from '../lib/workspace.js';
import { installAgent, agentIds, removeClaudeFiles } from '../lib/install.js';
import { installSkills, installMainPlugin, removeOtherCopies } from '../lib/claude-plugins.js';
import { pluginInstalled, NO_MODELING_ON_MAC } from '../lib/doctor.js';
import { organizeHint } from '../lib/organize.js';

export default function run(args, ctx) {
  const i = args.indexOf('--agent');
  const id = i === -1 ? undefined : args[i + 1]?.toLowerCase();
  if (!id) { ctx.err(`usage: pbi install --agent <${[...agentIds(), 'all'].join('|')}>\n`); return 2; }
  const root = findWorkspace(ctx.cwd);
  if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
  if ((ctx.platform ?? process.platform) === 'darwin') ctx.err(`note: powerbi-modeling MCP: ${NO_MODELING_ON_MAC}\n`);
  if (id === 'claude') {
    const code = setupClaude(ctx, root, { skills: !args.includes('--no-skills') });
    const hint = organizeHint(root);
    if (hint) ctx.out(`${hint}\n`);
    return code;
  }
  // claude-md: install Microsoft's skills first. That plugin ships its own powerbi-modeling MCP server,
  // so we leave ours out of .mcp.json to avoid two copies of the same tools.
  let skipServers = [];
  if (id === 'claude-md' && !args.includes('--no-skills')) {
    const s = installSkills(ctx.run);
    (s.ok ? ctx.out : ctx.err)(`skills: ${s.message}\n`);
    if (s.ok) for (const n of removeOtherCopies(ctx.run ?? undefined, ctx.home ?? homedir(), root)) ctx.out(`skills: ${n}\n`);
    if (s.ok || pluginInstalled(ctx.home ?? homedir(), root)) skipServers = ['powerbi-modeling'];
  }
  let code = 0;
  for (const a of id === 'all' ? agentIds().filter((x) => x !== 'claude' && x !== 'claude-md') : [id]) {
    try {
      const r = installAgent(root, a, { skipServers, skills: !args.includes('--no-skills') });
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

// The Claude route, shared by `pbi install --agent claude` and `pbi update`: one user-scope plugin copy, Microsoft's
// skills, then our CLAUDE.md block and .mcp.json entries removed because the plugin loads both. Files change only
// after the plugin is confirmed in. Returns the exit code.
export function setupClaude(ctx, root, { skills = true } = {}) {
  const home = ctx.home ?? homedir();
  const m = installMainPlugin(ctx.run, root, home);
  if (!m.ok) { ctx.err(`plugin: ${m.message}\n`); return 1; }
  ctx.out(`plugin: ${m.message}\n`);
  let code = 0;
  let skillsOk = false;
  if (skills) {
    const s = installSkills(ctx.run);
    (s.ok ? ctx.out : ctx.err)(`skills: ${s.message}\n`);
    if (s.ok) for (const n of removeOtherCopies(ctx.run ?? undefined, home, root)) ctx.out(`skills: ${n}\n`);
    else code = 1;
    skillsOk = s.ok;
  }
  // Microsoft's skills plugin brings powerbi-modeling; until it is confirmed, our .mcp.json entry stays.
  const keep = skillsOk || pluginInstalled(home, root) ? [] : ['powerbi-modeling'];
  for (const p of removeClaudeFiles(root, { keep }).written) ctx.out(`cleaned ${p} (the plugin loads the rules and MCP servers)\n`);
  if (code === 0) ctx.out('Ready. Restart Claude Code.\n');
  return code;
}
