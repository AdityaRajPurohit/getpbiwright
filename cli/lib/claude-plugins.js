import { spawnSync } from 'node:child_process';
import { REPO_SLUG, MARKETPLACE } from './agents.js';

export const SKILLS_PLUGIN = `powerbi-authoring@${MARKETPLACE}`;
export const SKILLS_MANUAL = `/plugin marketplace add ${REPO_SLUG}\n/plugin install ${SKILLS_PLUGIN}`;

// Fixed args only, no user input reaches the shell. On Windows the command is one string through the shell
// so claude.cmd is found (passing an args array with shell:true triggers Node's DEP0190 warning).
const defaultRun = (args) => process.platform === 'win32'
  ? spawnSync(`claude ${args.join(' ')}`, { encoding: 'utf8', shell: true, timeout: 120000 })
  : spawnSync('claude', args, { encoding: 'utf8', timeout: 120000 });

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
