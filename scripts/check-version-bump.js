// CI gate: a change to anything we ship must bump the version, or plugin users never receive it.
// Usage: node scripts/check-version-bump.js <base-ref>   (e.g. origin/main). PBI_SKIP_BUMP_CHECK=1 skips.
import { execFileSync } from 'node:child_process';

const SHIPPED = ['bin/', 'cli/', 'hooks/', 'rules/', 'skills/', 'templates/', 'adapters/', 'patterns/', 'commands/', '.claude-plugin/', 'package.json'];
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
const base = process.argv[2];
if (!base) { console.error('usage: check-version-bump.js <base-ref>'); process.exit(2); }
if (process.env.PBI_SKIP_BUMP_CHECK === '1') { console.log('version check skipped (no-release label)'); process.exit(0); }

const changed = git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean);
const shipped = changed.filter((f) => f !== 'package.json' && SHIPPED.some((p) => f.startsWith(p)));
if (!shipped.length) { console.log('no shipped files changed; no bump needed'); process.exit(0); }

const ver = (rev, file) => JSON.parse(git('show', `${rev}:${file}`)).version;
const [before, after] = [ver(base, 'package.json'), ver('HEAD', 'package.json')];
const plugin = ver('HEAD', '.claude-plugin/plugin.json');
if (before === after) {
  console.error(`Shipped files changed (${shipped.slice(0, 3).join(', ')}${shipped.length > 3 ? ', ...' : ''}) but package.json is still ${after}.\nBump the version in package.json and .claude-plugin/plugin.json, run npm run build:rules, or add the no-release label.`);
  process.exit(1);
}
if (plugin !== after) { console.error(`.claude-plugin/plugin.json is ${plugin} but package.json is ${after}; keep them equal.`); process.exit(1); }
console.log(`version bumped ${before} -> ${after}`);
