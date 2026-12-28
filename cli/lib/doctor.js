import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { homedir } from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import { MCP_SERVERS } from './agents.js';
import { readText } from './fsutil.js';
import { LEVELS } from './state.js';
import { staleRules, hasClaudeBlock, hasOtherAgent } from './install.js';
import { staleSkills } from './agent-skills.js';
import { mainPluginCopies, pluginSwitchedOff } from './claude-plugins.js';
import { VERSION, newer } from './version.js';
import { isSkippedDir, JOURNAL_DIR } from './layout.js';
import { organizeHint } from './organize.js';

export const NO_MODELING_ON_MAC = 'Microsoft ships it for Windows and Linux only: on macOS the rules, knowledge base, audit, requirements and board work, live model editing does not';
const HINT = '/plugin install powerbi-authoring@getpbiwright';

const norm = (p) => String(p ?? '').replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();

// Every *.SemanticModel folder under root, skipping SKIP_DIRS and report folders.
function findModels(dir) {
  const found = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    // Same skip rule as catalog.js: archived models are history, so they need no catalog entry.
    if (!e.isDirectory() || isSkippedDir(e.name) || e.name.toLowerCase() === JOURNAL_DIR) continue;
    const p = join(dir, e.name);
    if (e.name.toLowerCase().endsWith('.semanticmodel')) found.push(p);
    else if (!e.name.toLowerCase().endsWith('.report')) found.push(...findModels(p));
  }
  return found;
}

// Newest modification time of any file under dir.
function newestMtime(dir) {
  let max = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    max = Math.max(max, e.isDirectory() ? newestMtime(p) : statSync(p).mtimeMs);
  }
  return max;
}

// Models with no kb/catalog/<model>.md, or one older than the model's newest file.
export function staleCatalog(root) {
  return findModels(root).filter((model) => {
    const file = join(root, 'kb', 'catalog', `${basename(model)}.md`);
    return !existsSync(file) || statSync(file).mtimeMs < newestMtime(model);
  }).map((model) => basename(model));
}

// A user-scope install counts; a project/local install counts only for this workspace.
export function pluginInstalled(home, root) {
  const dir = join(home, '.claude', 'plugins');
  const f = join(dir, 'installed_plugins.json');
  if (existsSync(f)) {
    let j;
    try { j = JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { return false; }
    const all = j.plugins ?? j;
    return Object.entries(all).some(([k, v]) => k.startsWith('powerbi-authoring@')
      && (Array.isArray(v) ? v : [v]).some((e) => !e?.scope || e.scope === 'user' || (root && norm(e.projectPath) === norm(root))));
  }
  const cache = join(dir, 'cache');
  return existsSync(cache) && readdirSync(cache).some((m) => existsSync(join(cache, m, 'powerbi-authoring')));
}

// This workspace itself was set up for Claude: a project copy of the plugin, our block in CLAUDE.md, or one of our
// server entries in .mcp.json.
export function setUpForClaude(root, home) {
  if (mainPluginCopies(home, root).here.length || hasClaudeBlock(root)) return true;
  try {
    const cur = JSON.parse(readText(join(root, '.mcp.json')) || '{}').mcpServers ?? {};
    return Object.entries(MCP_SERVERS).some(([n, d]) => isDeepStrictEqual(cur[n], d) || isDeepStrictEqual(cur[n], { type: 'stdio', ...d }));
  } catch { return false; }
}

export function doctor(opts = {}) {
  const { exec = () => null, root = null, home = homedir() } = opts;
  const VER = /^\d+\.\d+\.\d+\S*$/;
  const out = [];
  const add = (check, fn) => {
    try { out.push({ check, ...fn() }); } catch (e) { out.push({ check, status: 'warn', detail: e.message }); }
  };
  const mcp = (check, pkg) => add(check, () => {
    const v = exec(`npm view ${pkg} version`);
    if (v && !VER.test(v)) return { status: 'warn', detail: 'unexpected output from npm view' };
    return v ? { status: 'ok', detail: `latest ${v} (auto-updates via @latest)` }
      : { status: 'warn', detail: 'offline: will update on next online launch' };
  });
  add('node', () => {
    const v = opts.nodeVersion ?? process.version;
    return Number(v.replace(/^v/, '').split('.')[0]) >= 22
      ? { status: 'ok', detail: v } : { status: 'fail', detail: `${v}; need Node 22 or newer` };
  });
  add('getpbiwright', () => {
    const latest = exec('npm view getpbiwright version');
    if (latest && !VER.test(latest)) return { status: 'warn', detail: 'unexpected output from npm view' };
    if (!latest) return { status: 'warn', detail: `${VERSION} installed; latest unknown (offline or not published)` };
    return latest === VERSION ? { status: 'ok', detail: VERSION }
      : { status: 'warn', detail: `${VERSION} installed; ${latest} available (npm i -g getpbiwright)` };
  });
  if ((opts.platform ?? process.platform) === 'darwin') add('powerbi-modeling MCP', () => ({ status: 'warn', detail: NO_MODELING_ON_MAC }));
  else mcp('powerbi-modeling MCP', '@microsoft/powerbi-modeling-mcp');
  mcp('fabric MCP', '@microsoft/fabric-mcp');
  add('workspace', () => root ? { status: 'ok', detail: root } : { status: 'warn', detail: 'not in a workspace (run pbi init)' });
  if (root) add('local data', () => {
    const tracked = exec(`git -C "${root}" ls-files .getpbiwright`);
    const paths = (tracked ?? '').split(/\r?\n/).filter((line) => line.startsWith('.getpbiwright/'));
    return paths.length
      ? { status: 'fail', detail: `tracked by git (client data could leak): ${paths.slice(0, 3).join(', ')}; run: git rm --cached -r .getpbiwright` }
      : { status: 'ok', detail: 'not tracked by git' };
  });
  if (root) add('state', () => {
    const f = join(root, '.getpbiwright', 'state.json');
    let s = null, bad = false;
    if (existsSync(f)) {
      // Same rule as state.js: only a JSON object is readable (a literal null, an array or a number is not).
      try { s = JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { bad = true; }
      if (!bad && (!s || typeof s !== 'object' || Array.isArray(s))) { bad = true; s = null; }
    }
    // A .corrupt file only matters until the level is set again.
    bad ||= existsSync(`${f}.corrupt`) && !LEVELS.includes(s?.level);
    return bad ? { status: 'warn', detail: 'state.json unreadable or reset (state.json.corrupt present); set your level again with: pbi mode <level>' }
      : { status: 'ok', detail: 'readable' };
  });
  if (root) add('rules', () => {
    const stale = [...staleRules(root).map((x) => x.path), ...staleSkills(root)];
    return stale.length
      ? { status: 'warn', detail: `out of date: ${stale.join(', ')}; run: pbi update` }
      : { status: 'ok', detail: 'installed rules match this version' };
  });
  if (root) add('kb catalog', () => {
    const stale = staleCatalog(root);
    return stale.length
      ? { status: 'warn', detail: `missing or older than the model: ${stale.slice(0, 3).join(', ')}${stale.length > 3 ? ` and ${stale.length - 3} more` : ''}; run: pbi kb catalog` }
      : { status: 'ok', detail: 'up to date' };
  });
  if (root) add('layout', () => {
    const hint = organizeHint(root);
    return hint ? { status: 'warn', detail: hint } : { status: 'ok', detail: 'nothing to organize' };
  });
  if (root) add('claude getpbiwright plugin', () => {
    const c = mainPluginCopies(home, root);
    const block = hasClaudeBlock(root);
    if (!c.user && !c.here.length) return block
      ? { status: 'warn', detail: 'not installed (CLAUDE.md rules only: no band, hooks or slash commands); run pbi update' }
      : { status: 'ok', detail: 'not used in this workspace' };
    if (c.user && c.here.length) return { status: 'warn', detail: 'installed twice (user and project scope), the older copy may win; run pbi update' };
    if (!c.user) return { status: 'warn', detail: `installed at ${c.here[0].scope} scope only; run pbi update` };
    if (pluginSwitchedOff(home, root).length) return { status: 'warn', detail: 'switched off; run pbi update' };
    if (c.user === 'unknown') return { status: 'warn', detail: 'installed, but its version is unknown; run pbi update' };
    if (newer(VERSION, c.user)) return { status: 'warn', detail: `${c.user} is older than the CLI (${VERSION}); run pbi update` };
    if (block) return { status: 'warn', detail: 'rules loaded twice (CLAUDE.md block and the plugin); run pbi update' };
    return { status: 'ok', detail: `${c.user} (user scope)` };
  });
  add('claude powerbi-authoring', () => {
    if (pluginInstalled(home, root)) return { status: 'ok', detail: 'installed' };
    // The plugin route can leave no trace in the workspace, so stay quiet only when another tool is set up here.
    return root && hasOtherAgent(root) && !setUpForClaude(root, home)
      ? { status: 'ok', detail: 'not installed (only Claude Code uses it)' }
      : { status: 'warn', detail: `not found; run ${HINT}` };
  });
  return out;
}
