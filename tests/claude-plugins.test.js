import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installSkills, installMainPlugin, mainPluginCopies } from '../cli/lib/claude-plugins.js';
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
  assert.match(out, /usage: pbi init/);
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

// installed_plugins.json as Claude Code writes it (with a BOM), in a fresh fake home.
const homeWith = (plugins) => {
  const h = mkdtempSync(join(tmpdir(), 'pbi-home-'));
  mkdirSync(join(h, '.claude', 'plugins'), { recursive: true });
  writeFileSync(join(h, '.claude', 'plugins', 'installed_plugins.json'), '\uFEFF' + JSON.stringify({ version: 2, plugins }));
  return h;
};
const OLD = { 'getpbiwright@getpbiwright': [
  { scope: 'user', version: '0.3.1' },
  { scope: 'project', projectPath: 'E:\\Ws', version: '0.3.2' },
  { scope: 'project', projectPath: 'D:\\other', version: '0.1.0' },
] };

test('mainPluginCopies reads the user copy and this workspace\'s copies, ignoring case and slashes', () => {
  assert.deepEqual(mainPluginCopies(homeWith(OLD), 'e:/ws/'), { user: '0.3.1', here: [{ scope: 'project' }] });
  assert.deepEqual(mainPluginCopies(mkdtempSync(join(tmpdir(), 'pbi-home-')), 'e:/ws'), { user: null, here: [] });
});

test('installMainPlugin updates an existing user copy and removes this workspace\'s project copy', () => {
  const calls = [];
  const r = installMainPlugin((a, o) => (calls.push([a.join(' '), o?.cwd]), ok), 'e:/ws', homeWith(OLD));
  assert.equal(r.ok, true);
  const cmds = calls.map((c) => c[0]);
  assert.ok(cmds.includes('plugin marketplace update getpbiwright'));
  assert.ok(cmds.includes('plugin update getpbiwright@getpbiwright --scope user'));
  assert.ok(!cmds.some((c) => c.startsWith('plugin install getpbiwright@getpbiwright')));
  const un = calls.find((c) => c[0] === 'plugin uninstall getpbiwright@getpbiwright --scope project');
  assert.ok(un, 'project copy removed');
  assert.equal(un[1], 'e:/ws');
});

test('installMainPlugin installs at user scope when there is no copy', () => {
  const calls = [];
  const r = installMainPlugin((a) => (calls.push(a.join(' ')), ok), 'e:/ws', mkdtempSync(join(tmpdir(), 'pbi-home-')));
  assert.equal(r.ok, true);
  assert.ok(calls.includes('plugin install getpbiwright@getpbiwright --scope user'));
  assert.match(r.message, /installed getpbiwright@getpbiwright/);
});

test('installMainPlugin: no claude CLI or a failed install gives the manual lines, no throw', () => {
  const none = installMainPlugin(() => ({ error: new Error('ENOENT'), status: null }));
  assert.equal(none.ok, false);
  assert.match(none.message, /\/plugin install getpbiwright@getpbiwright/);
  const bad = installMainPlugin((a) => (a[1] === 'install' ? { status: 1, stderr: 'boom\nmore' } : ok), 'e:/ws', mkdtempSync(join(tmpdir(), 'pbi-home-')));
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
  assert.ok(calls.includes('plugin install getpbiwright@getpbiwright --scope user'));
  assert.deepEqual(readdirSync(d).sort(), before);
  out = '';
  await main(['install', '--agent', 'claude-md'], ctx);
  assert.match(out, /pbi install --agent claude/);
});

// A workspace set up the old way (claude-md), as the test workspace was.
const claudeMdWorkspace = async () => {
  const d = mkdtempSync(join(tmpdir(), 'pbi-'));
  const home = mkdtempSync(join(tmpdir(), 'pbi-home-'));
  await main(['init'], { cwd: d, out: () => {}, err: () => {} });
  await main(['install', '--agent', 'claude-md', '--no-skills'], { cwd: d, home, out: () => {}, err: () => {} });
  return { d, home };
};
const START = '<!-- getpbiwright:start -->';
const readF = async (p) => (await import('node:fs')).readFileSync(p, 'utf8');

test('pbi install --agent claude: Ready line, no manual lines, and the old CLAUDE.md block is gone', async () => {
  const { d, home } = await claudeMdWorkspace();
  let out = '';
  const code = await main(['install', '--agent', 'claude'], { cwd: d, home, out: (s) => (out += s), err: (s) => (out += s), run: () => ok });
  assert.equal(code, 0);
  assert.match(out, /Ready\. Restart Claude Code\./);
  assert.doesNotMatch(out, /\/plugin marketplace add/);
  assert.doesNotMatch(await readF(join(d, 'CLAUDE.md')), new RegExp(START));
});

test('a failed plugin install keeps the CLAUDE.md block, prints the manual lines and exits 1', async () => {
  const { d, home } = await claudeMdWorkspace();
  let err = '';
  const run = (a) => (a[0] === 'plugin' && (a[1] === 'install' || a[1] === 'update') && a[2] === 'getpbiwright@getpbiwright' ? { status: 1, stderr: 'boom' } : ok);
  const code = await main(['install', '--agent', 'claude'], { cwd: d, home, out: () => {}, err: (s) => (err += s), run });
  assert.equal(code, 1);
  assert.match(err, /\/plugin install getpbiwright@getpbiwright/);
  assert.match(await readF(join(d, 'CLAUDE.md')), new RegExp(START));
});

test('pbi update with no claude CLI changes no files and exits 1', async () => {
  const { d, home } = await claudeMdWorkspace();
  const before = await readF(join(d, 'CLAUDE.md'));
  const code = await main(['update'], { cwd: d, home, out: () => {}, err: () => {}, exec: () => null, run: () => ({ error: new Error('ENOENT'), status: null }) });
  assert.equal(code, 1);
  assert.equal(await readF(join(d, 'CLAUDE.md')), before);
});

test('pbi update switches a claude-md workspace to the plugin', async () => {
  const { d, home } = await claudeMdWorkspace();
  let out = '';
  const code = await main(['update'], { cwd: d, home, out: (s) => (out += s), err: (s) => (out += s), exec: () => null, run: () => ok });
  assert.equal(code, 0, out);
  assert.match(out, /Ready\. Restart Claude Code\./);
  assert.doesNotMatch(await readF(join(d, 'CLAUDE.md')), new RegExp(START));
});

test('pbi update reinstalls stale rules for other agents', async () => {
  const { mkdirSync: mk } = await import('node:fs');
  const { renderAdapter } = await import('../cli/lib/agents.js');
  const d = mkdtempSync(join(tmpdir(), 'pbi-'));
  await main(['init'], { cwd: d, out: () => {}, err: () => {} });
  mk(join(d, '.cursor', 'rules'), { recursive: true });
  writeFileSync(join(d, '.cursor', 'rules', 'getpbiwright.mdc'), 'old rules\n');
  const code = await main(['update'], { cwd: d, home: mkdtempSync(join(tmpdir(), 'pbi-home-')), out: () => {}, err: () => {}, exec: () => null, run: () => ok });
  assert.equal(code, 0);
  const fresh = renderAdapter('cursor', await readF(new URL('../rules/getpbiwright.md', import.meta.url)));
  assert.equal((await readF(join(d, '.cursor', 'rules', 'getpbiwright.mdc'))).replace(/\r\n/g, '\n'), fresh);
});

test('pbi update says when npm has a newer version', async () => {
  const d = mkdtempSync(join(tmpdir(), 'pbi-'));
  await main(['init'], { cwd: d, out: () => {}, err: () => {} });
  let out = '';
  await main(['update'], { cwd: d, home: mkdtempSync(join(tmpdir(), 'pbi-home-')), out: (s) => (out += s), err: (s) => (out += s), exec: () => '9.9.9', run: () => ok });
  assert.match(out, /9\.9\.9 available: run npm i -g getpbiwright first/);
});

// Final review findings: the modeling server must survive every path where Microsoft's skills are not confirmed.
const mcpKeys = async (d) => Object.keys(JSON.parse(await readF(join(d, '.mcp.json'))).mcpServers).sort();

test('review: pbi update with no claude CLI and stale claude-md rules keeps powerbi-modeling', async () => {
  const { d, home } = await claudeMdWorkspace();
  const md = await readF(join(d, 'CLAUDE.md'));
  writeFileSync(join(d, 'CLAUDE.md'), md.replace(/<!-- getpbiwright:start -->[\s\S]*<!-- getpbiwright:end -->/, '<!-- getpbiwright:start -->\nold rules\n<!-- getpbiwright:end -->'));
  const code = await main(['update'], { cwd: d, home, out: () => {}, err: () => {}, exec: () => null, run: () => ({ error: new Error('ENOENT'), status: null }) });
  assert.equal(code, 1);
  assert.ok((await mcpKeys(d)).includes('powerbi-modeling'));
  assert.doesNotMatch(await readF(join(d, 'CLAUDE.md')), /old rules/, 'stale rules refreshed');
});

test('review: when the skills step fails, the claude route keeps powerbi-modeling in .mcp.json', async () => {
  const { d, home } = await claudeMdWorkspace();
  const run = (a) => (a[0] === 'plugin' && a[1] === 'install' && a[2] === 'powerbi-authoring@getpbiwright' ? { status: 1, stderr: 'no' } : ok);
  const code = await main(['install', '--agent', 'claude'], { cwd: d, home, out: () => {}, err: () => {}, run });
  assert.equal(code, 1);
  assert.ok((await mcpKeys(d)).includes('powerbi-modeling'));
});

test('review: the manual lines after a plugin failure include the powerbi-authoring install', () => {
  const r = installMainPlugin(() => ({ error: new Error('ENOENT'), status: null }), 'e:/ws', mkdtempSync(join(tmpdir(), 'pbi-home-')));
  assert.match(r.message, /\/plugin install powerbi-authoring@getpbiwright/);
});

test('review: a corrupt installed_plugins.json does not stop the claude route', async () => {
  const { d, home } = await claudeMdWorkspace();
  mkdirSync(join(home, '.claude', 'plugins'), { recursive: true });
  writeFileSync(join(home, '.claude', 'plugins', 'installed_plugins.json'), '{ not json');
  let out = '';
  const code = await main(['install', '--agent', 'claude'], { cwd: d, home, out: (s) => (out += s), err: (s) => (out += s), run: () => ok });
  assert.equal(code, 0, out);
  assert.doesNotMatch(await readF(join(d, 'CLAUDE.md')), new RegExp(START));
});
