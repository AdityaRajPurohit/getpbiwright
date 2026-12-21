import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installSkills, installMainPlugin } from '../cli/lib/claude-plugins.js';
import { main } from '../cli/pbi.js';

const ok = { status: 0, stdout: '', stderr: '' };

test('installSkills: adds marketplace then installs powerbi-authoring', () => {
  const calls = [];
  const r = installSkills((a) => (calls.push(a.join(' ')), ok));
  assert.equal(r.ok, true);
  assert.deepEqual(calls, ['--version', 'plugin marketplace add AdityaRajPurohit/getpbiwright', 'plugin install powerbi-authoring@getpbiwright']);
});

test('installSkills: no claude CLI gives manual steps, no throw', () => {
  const r = installSkills(() => ({ error: new Error('ENOENT'), status: null }));
  assert.equal(r.ok, false);
  assert.match(r.message, /\/plugin install powerbi-authoring@getpbiwright/);
});

test('installSkills: install failure reports first stderr line', () => {
  const r = installSkills((a) => (a[1] === 'install' ? { status: 1, stderr: 'boom\nmore' } : ok));
  assert.equal(r.ok, false);
  assert.match(r.message, /\(boom\)/);
});

test('pbi install --agent claude-md runs skills step; --no-skills skips it', async () => {
  const d = mkdtempSync(join(tmpdir(), 'pbi-'));
  writeFileSync(join(d, 'pbi-workspace.json'), '{}');
  const calls = [];
  let out = '', err = '';
  const ctx = { cwd: d, out: (s) => (out += s), err: (s) => (err += s), run: (a) => (calls.push(a.join(' ')), ok) };
  await main(['init'], ctx);
  await main(['install', '--agent', 'claude-md'], ctx);
  assert.match(out, /skills: installed powerbi-authoring@getpbiwright/);
  const n = calls.length;
  await main(['install', '--agent', 'claude-md', '--no-skills'], ctx);
  assert.equal(calls.length, n);
});

test('marketplace uses an https git url for the Microsoft subdir source', async () => {
  const { readFileSync } = await import('node:fs');
  const m = JSON.parse(readFileSync(new URL('../.claude-plugin/marketplace.json', import.meta.url), 'utf8'));
  const src = m.plugins.find((p) => p.name === 'powerbi-authoring').source;
  assert.match(src.url, /^https:\/\/github\.com\/microsoft\/skills-for-fabric\.git$/);
});

test('--help on any command prints help and does not run it', async () => {
  let out = '';
  const code = await main(['init', '--help'], { cwd: '/nonexistent', out: (s) => (out += s), err: () => {} });
  assert.equal(code, 0);
  assert.match(out, /Usage: pbi/);
});

test('claude-md: with the skills plugin, .mcp.json gets fabric only and our old modeling entry is removed', async () => {
  const { readFileSync, mkdirSync } = await import('node:fs');
  const d = mkdtempSync(join(tmpdir(), 'pbi-'));
  const h = mkdtempSync(join(tmpdir(), 'pbi-home-'));
  const ctx = { cwd: d, home: h, out: () => {}, err: () => {}, run: () => ok };
  await main(['init'], ctx);
  const { MCP_SERVERS } = await import('../cli/lib/agents.js');
  writeFileSync(join(d, '.mcp.json'), JSON.stringify({ mcpServers: { 'powerbi-modeling': MCP_SERVERS['powerbi-modeling'], mine: { command: 'x' } } }));
  await main(['install', '--agent', 'claude-md'], ctx);
  const j = JSON.parse(readFileSync(join(d, '.mcp.json'), 'utf8')).mcpServers;
  assert.deepEqual(Object.keys(j).sort(), ['fabric', 'mine']);
  // without the plugin (--no-skills, none installed) both servers are written
  const d2 = mkdtempSync(join(tmpdir(), 'pbi-'));
  await main(['init'], { ...ctx, cwd: d2 });
  await main(['install', '--agent', 'claude-md', '--no-skills'], { ...ctx, cwd: d2 });
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(d2, '.mcp.json'), 'utf8')).mcpServers).sort(), ['fabric', 'powerbi-modeling']);
});

test('other powerbi-authoring copies: removed for user + this workspace only, and only after ours installed', async () => {
  const { mkdirSync } = await import('node:fs');
  const d = mkdtempSync(join(tmpdir(), 'pbi-'));
  const h = mkdtempSync(join(tmpdir(), 'pbi-home-'));
  mkdirSync(join(h, '.claude/plugins'), { recursive: true });
  writeFileSync(join(h, '.claude/plugins/installed_plugins.json'), JSON.stringify({ plugins: {
    'powerbi-authoring@fabric-collection': [{ scope: 'user' }, { scope: 'project', projectPath: d }, { scope: 'project', projectPath: 'E:\\Elsewhere' }],
    'powerbi-authoring@getpbiwright': [{ scope: 'user' }],
    'fabric-skills@fabric-collection': [{ scope: 'user' }],
  } }));
  const calls = [];
  const run = (a, o) => (calls.push(a.join(' ') + (o?.cwd ? ' @cwd' : '')), ok);
  let out = '';
  const ctx = { cwd: d, home: h, out: (s) => (out += s), err: () => {}, run };
  await main(['init'], ctx);
  await main(['install', '--agent', 'claude-md'], ctx);
  const un = calls.filter((c) => c.startsWith('plugin uninstall'));
  assert.deepEqual(un, ['plugin uninstall powerbi-authoring@fabric-collection --scope user', 'plugin uninstall powerbi-authoring@fabric-collection --scope project @cwd']);
  assert.match(out, /uninstalled powerbi-authoring@fabric-collection \(user\), replaced by powerbi-authoring@getpbiwright/);
  // install failure: nothing is uninstalled
  calls.length = 0;
  const bad = (a, o) => (calls.push(a.join(' ')), a[1] === 'install' ? { status: 1, stderr: 'x' } : ok);
  await main(['install', '--agent', 'claude-md'], { ...ctx, run: bad });
  assert.equal(calls.filter((c) => c.startsWith('plugin uninstall')).length, 0);
});

test('installMainPlugin: refreshes the marketplace, then installs getpbiwright at project scope in the workspace', () => {
  const calls = [];
  const r = installMainPlugin((a, o) => (calls.push([a.join(' '), o?.cwd]), ok), '/ws');
  assert.equal(r.ok, true);
  assert.deepEqual(calls.map((c) => c[0]), ['--version', 'plugin marketplace add AdityaRajPurohit/getpbiwright', 'plugin marketplace update getpbiwright', 'plugin install getpbiwright@getpbiwright --scope project']);
  assert.equal(calls[3][1], '/ws');
});

test('installMainPlugin: no claude CLI or a failed install gives the manual lines, no throw', () => {
  const none = installMainPlugin(() => ({ error: new Error('ENOENT'), status: null }));
  assert.equal(none.ok, false);
  assert.match(none.message, /\/plugin install getpbiwright@getpbiwright/);
  const bad = installMainPlugin((a) => (a[1] === 'install' ? { status: 1, stderr: 'boom\nmore' } : ok));
  assert.equal(bad.ok, false);
  assert.match(bad.message, /\(boom\)/);
});

test('pbi install --agent claude installs the plugin and writes no files; claude-md points to it', async () => {
  const { readdirSync } = await import('node:fs');
  const d = mkdtempSync(join(tmpdir(), 'pbi-'));
  writeFileSync(join(d, 'pbi-workspace.json'), '{}');
  const calls = [];
  let out = '';
  const ctx = { cwd: d, home: mkdtempSync(join(tmpdir(), 'pbi-home-')), out: (s) => (out += s), err: () => {}, run: (a) => (calls.push(a.join(' ')), ok) };
  const before = readdirSync(d).sort();
  await main(['install', '--agent', 'claude'], ctx);
  assert.match(out, /plugin: installed getpbiwright@getpbiwright/);
  assert.ok(calls.includes('plugin install getpbiwright@getpbiwright --scope project'));
  assert.deepEqual(readdirSync(d).sort(), before);
  out = '';
  await main(['install', '--agent', 'claude-md'], ctx);
  assert.match(out, /pbi install --agent claude/);
});
