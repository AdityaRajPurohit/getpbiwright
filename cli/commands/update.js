import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { findWorkspace } from '../lib/workspace.js';
import { installAgent, staleRules, hasClaudeBlock } from '../lib/install.js';
import { mainPluginCopies } from '../lib/claude-plugins.js';
import { pluginInstalled } from '../lib/doctor.js';
import { MCP_SERVERS } from '../lib/agents.js';
import { readText } from '../lib/fsutil.js';
import { setupClaude } from './install.js';

const PKG = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const defaultExec = (cmd) => {
  try { return execSync(cmd, { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; }
  catch { return null; }
};
const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split(/[.-]/).slice(0, 3).map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};

// The workspace uses Claude when a getpbiwright plugin copy applies to it, CLAUDE.md holds our block, or
// .mcp.json holds one of our server entries.
function usesClaude(root, home) {
  const c = mainPluginCopies(home, root);
  if (c.user || c.here.length || hasClaudeBlock(root)) return true;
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
  if (latest && /^\d+\.\d+\.\d+/.test(latest) && newer(latest, PKG.version)) {
    ctx.out(`getpbiwright ${latest} available: run npm i -g getpbiwright first, then pbi update again\n`);
  }
  let code = 0;
  if (usesClaude(root, ctx.home ?? homedir())) {
    code = setupClaude(ctx, root);
    // No claude CLI (or the plugin failed): keep a claude-md workspace's rules current instead.
    if (code !== 0 && staleRules(root).some((s) => s.agent === 'claude-md')) {
      const skipServers = pluginInstalled(ctx.home ?? homedir(), root) ? ['powerbi-modeling'] : [];
      for (const p of installAgent(root, 'claude-md', { skipServers }).written) ctx.out(`wrote ${p}\n`);
    }
  }
  for (const s of staleRules(root)) {
    if (s.agent === 'claude' || s.agent === 'claude-md') continue;
    try {
      for (const p of installAgent(root, s.agent).written) ctx.out(`wrote ${p}\n`);
    } catch (e) {
      ctx.err(`error ${s.agent}: ${e.message}\n`);
      code = 1;
    }
  }
  if (code === 0) ctx.out('pbi update: done\n');
  return code;
}
