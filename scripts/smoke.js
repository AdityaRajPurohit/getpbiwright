// Packs the npm package, installs it into an empty folder and uses it like a new user would.
// Usage: node scripts/smoke.js   (CI runs it on Windows, Linux and macOS)
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'pbi-smoke-'));
const work = join(dir, 'my work'); // a space in the path, as on many PCs
mkdirSync(work);
// pbi runs with an empty home and without the claude CLI: a test must never reach this computer's real setup.
const home = join(dir, 'home');
mkdirSync(home);
const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === 'path');
const bare = [dirname(process.execPath), ...(process.platform === 'win32' ? [join(process.env.SystemRoot, 'System32')] : ['/usr/bin', '/bin'])].filter((d) => !['claude', 'claude.cmd', 'claude.exe'].some((n) => existsSync(join(d, n))));
const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, '.claude'), GETPBIWRIGHT_HOME: join(home, 'pbi'), [pathKey]: bare.join(delimiter) };
const sh = (cmd, cwd, e = process.env) => execSync(cmd, { cwd, env: e, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const prefix = join(dir, 'global');
const step = (name, fn) => { const r = fn(); console.log(`ok  ${name}`); return r; };
let server;
try {
  const [{ filename: tgz, files }] = JSON.parse(sh(`npm pack --json --pack-destination "${dir}"`, repo));
  step('only files from git are packed', () => {
    const tracked = new Set(sh('git ls-files', repo).split('\n'));
    assert.deepEqual(files.map((f) => f.path).filter((p) => !tracked.has(p)), []);
  });
  step('npm install', () => sh(`npm install -g --prefix "${prefix}" "${join(dir, tgz)}"`, dir));
  const bin = process.platform === 'win32' ? join(prefix, 'pbi.cmd') : join(prefix, 'bin', 'pbi');
  const pbi = (args) => sh(`"${bin}" ${args}`, work, env);
  const { version } = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));
  step('version', () => assert.ok(pbi('--version').includes(version)));
  step('init, new', () => { pbi('init'); pbi('new Sales'); });
  step('install for every tool', () => {
    pbi('install --agent all');
    for (const f of ['AGENTS.md', 'GEMINI.md', '.agents/skills/pbi-req/SKILL.md', '.codex/config.toml', '.cursor/mcp.json']) assert.ok(existsSync(join(work, f)), f);
  });
  step('update', () => pbi('update'));
  step('doctor', () => { const out = pbi('doctor'); assert.doesNotMatch(out, /out of date: /); });
  step('audit', () => {
    const sample = join(prefix, process.platform === 'win32' ? '' : 'lib', 'node_modules', 'getpbiwright', 'examples', 'sample-pbip');
    try { pbi(`audit "${sample}"`); assert.fail('the sample has errors'); } catch (e) { assert.match(String(e.stdout), /3 errors, 3 warnings/); }
  });
  step('kb', () => { pbi('kb add --type gotcha --subject "Sales" --source test -- "Net revenue excludes tax"'); assert.match(pbi('kb find revenue'), /excludes tax/); });

  const cli = join(prefix, process.platform === 'win32' ? '' : 'lib', 'node_modules', 'getpbiwright', 'cli', 'pbi.js');
  server = spawn(process.execPath, [cli, 'board', '--serve'], { cwd: work, env, stdio: ['ignore', 'pipe', 'inherit'] });
  const url = await new Promise((done, fail) => {
    let text = '';
    const t = setTimeout(() => fail(new Error(`no board address: ${text}`)), 20000);
    server.stdout.on('data', (c) => { text += c; const m = text.match(/http:\/\/\S+/); if (m) { clearTimeout(t); done(new URL(m[0])); } });
  });
  const res = await fetch(`${url.origin}/api/add`, { method: 'POST', headers: { 'X-Pbi-Token': url.searchParams.get('t'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ project: 'Sales', title: 'Margin by region', original: 'Show margin per region' }) });
  assert.equal(res.status, 200, await res.text());
  step('requirement sent from the board', () => { assert.ok(existsSync(join(work, 'projects/Sales/requirements/REQ-001.md'))); pbi('req validate'); });
  console.log(`smoke test passed: ${version} on ${process.platform}`);
} finally {
  if (server && server.exitCode === null) { const gone = new Promise((r) => server.once('exit', r)); server.kill(); await gone; }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
