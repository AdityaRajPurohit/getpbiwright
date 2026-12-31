import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_SLUG, MARKETPLACE } from './agents.js';

export const SKILLS_PLUGIN = `powerbi-authoring@${MARKETPLACE}`;
export const MAIN_PLUGIN = `getpbiwright@${MARKETPLACE}`;
export const MAIN_MANUAL = `/plugin marketplace add ${REPO_SLUG}\n/plugin install ${MAIN_PLUGIN}\n/plugin install powerbi-authoring@${MARKETPLACE}`;
export const SKILLS_MANUAL = `/plugin marketplace add ${REPO_SLUG}\n/plugin install ${SKILLS_PLUGIN}`;

// Fixed args only (a plugin key read from Claude's own list is checked first), no user input reaches the shell. On Windows the command is one string through the shell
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
  let all;
  try { all = JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { return []; } // unreadable: nothing to remove
  const found = [];
  for (const [key, v] of Object.entries(all.plugins ?? all)) {
    if (!key.startsWith('powerbi-authoring@') || key === SKILLS_PLUGIN || !/^[\w.@-]+$/.test(key)) continue;
    for (const e of Array.isArray(v) ? v : [v]) {
      const scope = e?.scope ?? 'user';
      if (scope === 'user') found.push({ key, scope });
      else if (['project', 'local'].includes(scope) && root && norm(e.projectPath) === norm(root)) found.push({ key, scope, cwd: root });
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

// The getpbiwright plugin copies that matter here: the user-scope version (null when none), and project or
// local copies registered for this workspace. Other workspaces' copies are not ours. Never throws.
export function mainPluginCopies(home, root) {
  const out = { user: null, here: [] };
  try {
    const f = join(home, '.claude', 'plugins', 'installed_plugins.json');
    if (!existsSync(f)) return out;
    const all = JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
    const v = (all.plugins ?? all)[MAIN_PLUGIN];
    for (const e of Array.isArray(v) ? v : v ? [v] : []) {
      const scope = e?.scope ?? 'user';
      if (scope === 'user') out.user = String(e?.version ?? 'unknown');
      else if (root && norm(e?.projectPath) === norm(root)) out.here.push({ scope });
    }
  } catch { /* unreadable: treat as no copies */ }
  return out;
}

// Scopes whose settings switch our installed plugin off, for this workspace. Empty when it is on, or not installed.
// A switched-off plugin cannot warn anyone, so the CLI does. Never throws.
export function pluginSwitchedOff(home, root) {
  const copies = mainPluginCopies(home, root);
  if (!copies.user && !copies.here.length) return [];
  const places = [['user', join(home, '.claude', 'settings.json')],
    ...(root ? [['project', join(root, '.claude', 'settings.json')], ['local', join(root, '.claude', 'settings.local.json')]] : [])];
  const said = places.map(([scope, f]) => {
    try { return [scope, JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, '')).enabledPlugins?.[MAIN_PLUGIN]]; } catch { return [scope, undefined]; }
  }).filter(([, v]) => typeof v === 'boolean');
  // The most specific scope wins; it is off only when that one says false.
  return said.length && said.at(-1)[1] === false ? said.filter(([, v]) => v === false).map(([scope]) => scope) : [];
}

// Best effort: one copy of the getpbiwright plugin (rules hook, slash commands, band), at user scope, on the
// marketplace's latest version. Updates a user copy or installs one, then removes this workspace's project or
// local copies so the old one cannot win. Never throws. Returns {ok, message}.
export function installMainPlugin(run = defaultRun, root, home) {
  const manual = `Install the plugin inside Claude Code:\n${MAIN_MANUAL}`;
  const probe = run(['--version']);
  if (probe.error || probe.status !== 0) return { ok: false, message: `claude CLI not found on PATH. ${manual}` };
  run(['plugin', 'marketplace', 'add', REPO_SLUG]);
  run(['plugin', 'marketplace', 'update', MARKETPLACE]);
  const copies = mainPluginCopies(home, root);
  const r = copies.user
    ? run(['plugin', 'update', MAIN_PLUGIN, '--scope', 'user'])
    : run(['plugin', 'install', MAIN_PLUGIN, '--scope', 'user']);
  if (r.error || r.status !== 0) {
    const why = String(r.stderr || r.stdout || r.error?.message || '').trim().split('\n')[0];
    return { ok: false, message: `could not ${copies.user ? 'update' : 'install'} ${MAIN_PLUGIN}${why ? ` (${why})` : ''}. ${manual}` };
  }
  const notes = [];
  for (const c of copies.here) {
    const u = run(['plugin', 'uninstall', MAIN_PLUGIN, '--scope', c.scope], { cwd: root });
    if (u.error || u.status !== 0) notes.push(` Could not remove the ${c.scope} copy; run: claude plugin uninstall ${MAIN_PLUGIN} --scope ${c.scope}`);
  }
  for (const scope of pluginSwitchedOff(home, root)) {
    const e = run(['plugin', 'enable', MAIN_PLUGIN, '--scope', scope], scope === 'user' ? {} : { cwd: root });
    notes.push(e.error || e.status !== 0
      ? ` It is switched off (${scope}); run: claude plugin enable ${MAIN_PLUGIN} --scope ${scope}` : ` It was switched off (${scope}): switched on.`);
  }
  return { ok: true, message: `${copies.user ? 'updated' : 'installed'} ${MAIN_PLUGIN} (user scope)${notes.join('')}` };
}
