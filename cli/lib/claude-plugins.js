import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_SLUG, MARKETPLACE } from './agents.js';

export const SKILLS_PLUGIN = `powerbi-authoring@${MARKETPLACE}`;
export const MAIN_PLUGIN = `getpbiwright@${MARKETPLACE}`;
export const MAIN_MANUAL = `/plugin marketplace add ${REPO_SLUG}\n/plugin install ${MAIN_PLUGIN}`;
export const SKILLS_MANUAL = `/plugin marketplace add ${REPO_SLUG}\n/plugin install ${SKILLS_PLUGIN}`;

// Fixed args only, no user input reaches the shell. On Windows the command is one string through the shell
// so claude.cmd is found (passing an args array with shell:true triggers Node's DEP0190 warning).
const defaultRun = (args, opts = {}) => process.platform === 'win32'
  ? spawnSync(`claude ${args.join(' ')}`, { encoding: 'utf8', shell: true, timeout: 120000, ...opts })
  : spawnSync('claude', args, { encoding: 'utf8', timeout: 120000, ...opts });

const norm = (p) => String(p ?? '').replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();

// Other copies of Microsoft's powerbi-authoring (e.g. from the fabric-collection marketplace) that apply to this
// workspace: user-scope installs, and project/local installs for this very workspace. Other projects' are not ours.
export function otherCopies(home, root) {
  const f = join(home, '.claude', 'plugins', 'installed_plugins.json');
  if (!existsSync(f)) return [];
  const all = JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
  const found = [];
  for (const [key, v] of Object.entries(all.plugins ?? all)) {
    if (!key.startsWith('powerbi-authoring@') || key === SKILLS_PLUGIN) continue;
    for (const e of Array.isArray(v) ? v : [v]) {
      const scope = e?.scope ?? 'user';
      if (scope === 'user') found.push({ key, scope });
      else if (root && norm(e.projectPath) === norm(root)) found.push({ key, scope, cwd: root });
    }
  }
  return found;
}

// Call only after our copy installed. Uninstalls the other copies so one set of skills and MCP tools is left.
export function removeOtherCopies(run = defaultRun, home, root) {
  const notes = [];
  for (const c of otherCopies(home, root)) {
    const r = run(['plugin', 'uninstall', c.key, '--scope', c.scope], c.cwd ? { cwd: c.cwd } : {});
    notes.push(r.error || r.status !== 0
      ? `could not uninstall ${c.key} (${c.scope}); run: claude plugin uninstall ${c.key} --scope ${c.scope}`
      : `uninstalled ${c.key} (${c.scope}), replaced by ${SKILLS_PLUGIN}`);
  }
  return notes;
}

// Best effort: install Microsoft's powerbi-authoring skills through the claude CLI. Never throws.
// Returns {ok: boolean, message: string}.
export function installSkills(run = defaultRun) {
  const manual = `Install the Power BI skills inside Claude Code:\n${SKILLS_MANUAL}`;
  const probe = run(['--version']);
  if (probe.error || probe.status !== 0) return { ok: false, message: `claude CLI not found on PATH. ${manual}` };
  // marketplace add may report "already added"; the install result decides.
  run(['plugin', 'marketplace', 'add', REPO_SLUG]);
  const r = run(['plugin', 'install', SKILLS_PLUGIN]);
  if (r.error || r.status !== 0) {
    const why = String(r.stderr || r.stdout || r.error?.message || '').trim().split('\n')[0];
    return { ok: false, message: `could not install ${SKILLS_PLUGIN}${why ? ` (${why})` : ''}. ${manual}` };
  }
  return { ok: true, message: `installed ${SKILLS_PLUGIN}` };
}

// Best effort: install the getpbiwright plugin (rules hook, slash commands, band) for this workspace through the
// claude CLI, project scope. Refreshes the marketplace first so an old cached version is not installed. Never throws.
export function installMainPlugin(run = defaultRun, root) {
  const manual = `Install the plugin inside Claude Code:\n${MAIN_MANUAL}`;
  const probe = run(['--version']);
  if (probe.error || probe.status !== 0) return { ok: false, message: `claude CLI not found on PATH. ${manual}` };
  const opts = root ? { cwd: root } : {};
  run(['plugin', 'marketplace', 'add', REPO_SLUG], opts);
  run(['plugin', 'marketplace', 'update', MARKETPLACE], opts);
  const r = run(['plugin', 'install', MAIN_PLUGIN, '--scope', 'project'], opts);
  if (r.error || r.status !== 0) {
    const why = String(r.stderr || r.stdout || r.error?.message || '').trim().split('\n')[0];
    return { ok: false, message: `could not install ${MAIN_PLUGIN}${why ? ` (${why})` : ''}. ${manual}` };
  }
  return { ok: true, message: `installed ${MAIN_PLUGIN}. Restart Claude Code to load the band, slash commands and hooks` };
}
