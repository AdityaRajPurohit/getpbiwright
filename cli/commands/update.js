import { execSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { findWorkspace } from '../lib/workspace.js';
import { installAgent, staleRules, hasClaudeBlock } from '../lib/install.js';
import { staleSkills, writeSkills } from '../lib/agent-skills.js';
import { mainPluginCopies } from '../lib/claude-plugins.js';
import { pluginInstalled } from '../lib/doctor.js';
import { MCP_SERVERS } from '../lib/agents.js';
import { readText } from '../lib/fsutil.js';
import { VERSION, newer } from '../lib/version.js';
import { setupClaude } from './install.js';

const defaultExec = (cmd) => {
  try { return execSync(cmd, { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; }
  catch { return null; }
};
// This workspace itself was set up for Claude: a project copy of the plugin, our block in CLAUDE.md, or one of our
// server entries in .mcp.json.
function setUpForClaude(root, home) {
  if (mainPluginCopies(home, root).here.length || hasClaudeBlock(root)) return true;
  try {
    const cur = JSON.parse(readText(join(root, '.mcp.json')) || '{}').mcpServers ?? {};
    return Object.entries(MCP_SERVERS).some(([n, d]) => isDeepStrictEqual(cur[n], d) || isDeepStrictEqual(cur[n], { type: 'stdio', ...d }));
  } catch { return false; }
}

// Repairs the agent setup after `npm i -g getpbiwright`: the Claude plugin route, and stale rules for other agents.
export default function run(args, ctx) {
  const root = findWorkspace(ctx.cwd);
  if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
  const latest = (ctx.exec ?? defaultExec)('npm view getpbiwright version');
  if (latest && /^\d+\.\d+\.\d+/.test(latest) && newer(latest, VERSION)) {
    ctx.out(`getpbiwright ${latest} available: run npm i -g getpbiwright first, then pbi update again\n`);
  }
  let code = 0;
  const home = ctx.home ?? homedir();
  const here = setUpForClaude(root, home);
  if (here || mainPluginCopies(home, root).user) {
    // A user-wide plugin is kept current from any workspace, but Microsoft's skills are only added where this
    // workspace was set up for Claude (a Codex or Cursor workspace did not ask for them).
    code = setupClaude(ctx, root, { skills: here || pluginInstalled(home, root) });
    // No claude CLI (or the plugin failed): keep a claude-md workspace's rules current instead.
    if (code !== 0 && staleRules(root).some((s) => s.agent === 'claude-md')) {
      const skipServers = pluginInstalled(home, root) ? ['powerbi-modeling'] : [];
      for (const p of installAgent(root, 'claude-md', { skipServers }).written) ctx.out(`wrote ${p}\n`);
    }
  }
  for (const s of staleRules(root)) {
    if (s.agent === 'claude' || s.agent === 'claude-md') continue;
    try {
      // Rules only: AGENTS.md is shared, so the agent named here may not be the one in use.
      for (const p of installAgent(root, s.agent, { rulesOnly: true }).written) ctx.out(`wrote ${p}\n`);
    } catch (e) {
      ctx.err(`error ${s.agent}: ${e.message}\n`);
      code = 1;
    }
  }
  for (const dir of staleSkills(root)) {
    const { written, kept } = writeSkills(root, dir);
    if (written.length) ctx.out(`wrote ${dir}/ (${written.length} skills)\n`);
    if (kept.length) ctx.out(`kept your own version of ${kept.join(', ')}\n`);
  }
  if (code === 0) ctx.out('pbi update: done\n');
  return code;
}
