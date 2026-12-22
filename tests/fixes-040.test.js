import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ws, cli } from './req-helpers.js';
import { addReq, boardSummary, createImpact, listProjects, updateImpact, setStatus } from '../cli/lib/req.js';
import { recordSession } from '../cli/lib/board.js';
import { openInBrowser, openers } from '../cli/lib/open.js';
import { newer } from '../cli/lib/version.js';
import { pluginSwitchedOff, installMainPlugin } from '../cli/lib/claude-plugins.js';
import { removeClaudeFiles, installAgent } from '../cli/lib/install.js';
import { doctor } from '../cli/lib/doctor.js';
import { readXlsx, writeXlsx } from '../cli/lib/table.js';

const PBI = fileURLToPath(new URL('../cli/pbi.js', import.meta.url));
const file = (...p) => readFileSync(join(...p), 'utf8');
const temp = () => mkdtempSync(join(tmpdir(), 'pbi-fix-'));

test('import by path: a file in a folder next to inbox/ is copied, never deleted', async () => {
  const d = ws();
  const dir = join(d, 'projects', 'Sales', 'requirements', 'inbox-backup');
  mkdirSync(dir);
  const f = join(dir, 'ask.md');
  writeFileSync(f, 'Title: Margin page\n\nWe need a margin page.');
  const r = await cli(['req', 'import', f, '--apply'], d);
  assert.match(r.out, /copied to processed/);
  assert.ok(existsSync(f), 'the original outside inbox/ stays');
});

test('an impact decision and objects holding $1 or $& are written as typed', () => {
  const d = ws();
  addReq(d, { title: 'Budget', original: 'x' });
  const { id } = createImpact(d, { id: 'REQ-001' });
  updateImpact(d, { impact: id, objects: 'Sales[Cost $1]', decision: 'costs $100, and $& stays' });
  const text = file(d, 'projects', 'Sales', 'requirements', 'impact', `${id}.md`);
  assert.match(text, /: costs \$100, and \$& stays\n/);
  assert.match(text, /^- Sales\[Cost \$1\]$/m);
  assert.equal(text.match(/^## Decision$/gm).length, 1);
});

test('an existing Projects/ folder is used by requirements and the board, on any disk', () => {
  const d = ws();
  renameSync(join(d, 'projects'), join(d, 'tmp-projects'));
  renameSync(join(d, 'tmp-projects'), join(d, 'Projects'));
  assert.deepEqual(listProjects(d), ['Sales']);
  const r = addReq(d, { title: 'A', original: 'a' });
  assert.ok(r.file.startsWith('Projects'));
  assert.ok(existsSync(join(d, 'Projects', 'Sales', 'requirements', 'REQ-001.md')));
  assert.equal(boardSummary(d).open, 1);
});

test('a dropped (Deprecated) dependency no longer blocks', () => {
  const d = ws();
  addReq(d, { title: 'A', original: 'a' });
  addReq(d, { title: 'B', original: 'b', set: { depends_on: 'REQ-001' } });
  assert.equal(boardSummary(d).blocked, 1);
  setStatus(d, { id: 'REQ-001', status: 'Deprecated' });
  assert.equal(boardSummary(d).blocked, 0);
});

test('sessions that end a turn at the same moment all keep their ledger row', async () => {
  const d = ws(), home = temp();
  const run = (i) => new Promise((done) => {
    spawn(process.execPath, [PBI, 'board', 'record', JSON.stringify({ key: `s${i}`, started: '2026-12-01 10:00' })],
      { cwd: d, env: { ...process.env, GETPBIWRIGHT_HOME: home }, stdio: 'ignore' }).on('close', done);
  });
  const codes = await Promise.all(Array.from({ length: 8 }, (_, i) => run(i)));
  assert.deepEqual(codes, Array(8).fill(0));
  assert.equal(file(d, '.getpbiwright', 'ledger.csv').trim().split('\n').length, 9);
  assert.equal(existsSync(join(d, '.getpbiwright', 'ledger.csv.lock')), false);
  recordSession(d, { key: 's1' }, { home });
  assert.equal(file(d, '.getpbiwright', 'ledger.csv').trim().split('\n').length, 9, 'same key updates its row');
});

test('no browser: openInBrowser says so instead of crashing, and pbi board --open prints the path', async () => {
  assert.equal(await openInBrowser('x', [['definitely-not-a-program', []]]), false);
  assert.ok(!openers('win32').flat(2).includes('cmd'), 'no shell on Windows: & in a path is safe');
  assert.deepEqual(openers('linux').map((o) => o[0]), ['xdg-open', 'wslview', 'gio']);
});

test('newer: compares versions, unknown is never older', () => {
  assert.equal(newer('0.10.0', '0.9.9'), true);
  assert.equal(newer('0.3.3', '0.3.3'), false);
  assert.equal(newer('0.4.0', 'unknown'), false);
});

// A home folder where the plugin is installed for the user, with this enabledPlugins value.
const PLUGIN = 'getpbiwright@getpbiwright';
function home(enabled, version = '0.4.0') {
  const h = temp();
  mkdirSync(join(h, '.claude', 'plugins'), { recursive: true });
  writeFileSync(join(h, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { [PLUGIN]: [{ scope: 'user', version }] } }));
  writeFileSync(join(h, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { [PLUGIN]: enabled } }));
  return h;
}

test('a switched-off plugin: found, switched on by install, named by doctor and by other commands on stderr', () => {
  const d = ws(), off = home(false), on = home(true);
  assert.deepEqual(pluginSwitchedOff(off, d), ['user']);
  assert.deepEqual(pluginSwitchedOff(on, d), []);
  assert.deepEqual(pluginSwitchedOff(temp(), d), [], 'not installed is not switched off');
  mkdirSync(join(d, '.claude'));
  writeFileSync(join(d, '.claude', 'settings.local.json'), JSON.stringify({ enabledPlugins: { [PLUGIN]: true } }));
  assert.deepEqual(pluginSwitchedOff(off, d), [], 'the workspace says on, and it wins');
  rmSync(join(d, '.claude'), { recursive: true });

  const calls = [];
  const r = installMainPlugin((a) => (calls.push(a.join(' ')), { status: 0 }), d, off);
  assert.ok(calls.includes(`plugin enable ${PLUGIN} --scope user`));
  assert.match(r.message, /switched on/);
  const row = (h) => doctor({ root: d, home: h }).find((x) => x.check === 'claude getpbiwright plugin');
  assert.match(row(off).detail, /switched off; run pbi update/);
  assert.match(row(home(true, null)).detail, /version is unknown/);

  const run = (h, ...args) => spawnSync(process.execPath, [PBI, ...args], { cwd: d, encoding: 'utf8', env: { ...process.env, HOME: h, USERPROFILE: h } });
  const s = run(off, 'req', 'summary', '--json');
  assert.match(s.stderr, /switched off in Claude Code: run pbi update/);
  assert.equal(typeof JSON.parse(s.stdout).open, 'number', 'stdout stays clean for programs');
  assert.equal(run(on, 'mode').stderr, '');
});

test('pbi update leaves Microsoft skills out of a workspace that never used Claude', async () => {
  const d = ws(), h = home(true);
  installAgent(d, 'codex');
  const calls = [];
  const { main } = await import('../cli/pbi.js');
  const run = async () => main(['update'], { cwd: d, home: h, out: () => {}, err: () => {}, exec: () => null, run: (a) => (calls.push(a.join(' ')), { status: 0 }) });
  await run();
  assert.ok(calls.some((c) => c.startsWith('plugin update getpbiwright')), 'the user-wide plugin still follows the CLI');
  assert.ok(!calls.some((c) => c.includes('powerbi-authoring')));
  installAgent(d, 'claude-md');
  await run();
  assert.ok(calls.some((c) => c.includes('install powerbi-authoring')));
});

test('.mcp.json that held only our servers is removed; one with anything else stays', () => {
  const d = ws();
  installAgent(d, 'claude-md');
  removeClaudeFiles(d);
  assert.equal(existsSync(join(d, '.mcp.json')), false);
  installAgent(d, 'claude-md');
  const cfg = JSON.parse(file(d, '.mcp.json'));
  cfg.mcpServers.mine = { command: 'x' };
  writeFileSync(join(d, '.mcp.json'), JSON.stringify(cfg));
  removeClaudeFiles(d);
  assert.deepEqual(JSON.parse(file(d, '.mcp.json')), { mcpServers: { mine: { command: 'x' } } });
});

test('doctor says live model editing is not available on macOS', () => {
  const row = (platform) => doctor({ platform, exec: () => '1.0.2', home: temp() }).find((x) => x.check === 'powerbi-modeling MCP');
  assert.equal(row('darwin').status, 'warn');
  assert.match(row('darwin').detail, /Windows and Linux only/);
  assert.equal(row('linux').status, 'ok');
});

test('help: each command has its own, and -h inside the user\'s words is not a flag', async () => {
  const d = ws();
  for (const c of ['init', 'new', 'kb', 'req', 'board', 'organize', 'mode', 'install', 'update', 'audit', 'doctor'])
    assert.match((await cli([c, '--help'], d)).out, new RegExp(`^usage: pbi ${c}`), c);
  assert.match((await cli(['req', 'add', '--title', 'T', '--', 'show', '-h', 'column'], d)).out, /created REQ-001/);
});

test('project names that would vanish or break on Windows are refused', async () => {
  const d = ws();
  for (const n of ['_hidden', '.git', 'CON', 'name.']) assert.equal((await cli(['new', n], d)).code, 1, n);
  assert.equal((await cli(['new', ' Finance '], d)).code, 0);
  assert.ok(listProjects(d).includes('Finance'));
});

test('xlsx export keeps long text with special characters readable', () => {
  assert.equal(readXlsx(writeXlsx([['a'], ['&'.repeat(40000)]]))[1][0].length, 32000);
});

test('stop hook: a model change through the modeling MCP counts as work, a read does not', () => {
  const STOP = fileURLToPath(new URL('../hooks/stop.js', import.meta.url));
  const run = (operation) => {
    const d = ws();
    const t = join(d, 't.jsonl');
    writeFileSync(t, JSON.stringify({ message: { content: [{ type: 'tool_use', name: 'mcp__plugin_x_powerbi-modeling-mcp__measure_operations', input: { request: { operation } } }] } }));
    return spawnSync(process.execPath, [STOP], { input: JSON.stringify({ cwd: d, session_id: 's', transcript_path: t }), encoding: 'utf8' }).stdout;
  };
  assert.match(run('Create'), /recorded no findings/);
  assert.equal(run('List'), '');
});

test('the rules leave room for the session line inside the hook limit', () => {
  assert.ok(file(fileURLToPath(new URL('../rules/getpbiwright.md', import.meta.url))).length < 9500 - 1200);
});
