import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initWorkspace } from '../cli/lib/workspace.js';
import { installAgent, removeClaudeFiles } from '../cli/lib/install.js';
import { existsSync } from 'node:fs';
import { MCP_SERVERS } from '../cli/lib/agents.js';
import { main } from '../cli/pbi.js';

const ws = () => { const d = mkdtempSync(join(tmpdir(), 'pbi-inst-')); initWorkspace(d, { name: 't' }); return d; };
const rd = (d, p) => readFileSync(join(d, p), 'utf8');

test('cursor merges BOM-prefixed mcp.json and is idempotent', () => {
  const d = ws();
  mkdirSync(join(d, '.cursor'));
  writeFileSync(join(d, '.cursor/mcp.json'), '\uFEFF{"mcpServers":{"other":{"command":"x"}}}');
  const r1 = installAgent(d, 'cursor');
  const j = JSON.parse(rd(d, '.cursor/mcp.json'));
  assert.equal(j.mcpServers.other.command, 'x');
  assert.ok(j.mcpServers['powerbi-modeling'] && j.mcpServers.fabric);
  assert.ok(r1.written.includes('.cursor/mcp.json'));
  const a = rd(d, '.cursor/mcp.json'), b = rd(d, '.cursor/rules/getpbiwright.mdc');
  assert.deepEqual(installAgent(d, 'cursor').written, []);
  assert.equal(rd(d, '.cursor/mcp.json'), a);
  assert.equal(rd(d, '.cursor/rules/getpbiwright.mdc'), b);
});

test('codex keeps user text, one block, writes the project config', () => {
  const d = ws();
  writeFileSync(join(d, 'AGENTS.md'), '# Mine\nkeep me\n');
  const r = installAgent(d, 'codex');
  installAgent(d, 'codex');
  const t = rd(d, 'AGENTS.md');
  assert.ok(t.startsWith('# Mine\nkeep me\n\n<!-- getpbiwright:start -->'));
  assert.equal(t.split('<!-- getpbiwright:start -->').length, 2);
  assert.ok(rd(d, '.codex/config.toml').includes('[mcp_servers.powerbi-modeling]'));
  assert.match(r.printed, /trust/);
});

test('block replace preserves text around it; corrupt markers throw', () => {
  const d = ws();
  writeFileSync(join(d, 'GEMINI.md'), 'top\n\n<!-- getpbiwright:start -->\nOLDTEXT\n<!-- getpbiwright:end -->\n\nbottom\n');
  installAgent(d, 'gemini');
  const t = rd(d, 'GEMINI.md');
  assert.ok(t.startsWith('top\n\n<!-- getpbiwright:start -->') && t.endsWith('<!-- getpbiwright:end -->\n\nbottom\n'));
  assert.ok(!t.includes('OLDTEXT'));
  writeFileSync(join(d, 'GEMINI.md'), 'x\n<!-- getpbiwright:start -->\n');
  assert.throws(() => installAgent(d, 'gemini'), /GEMINI\.md/);
});

test('malformed mcp json is not overwritten and does not throw', () => {
  const d = ws();
  mkdirSync(join(d, '.cursor'));
  writeFileSync(join(d, '.cursor/mcp.json'), '{bad');
  assert.match(installAgent(d, 'cursor').printed, /mcp\.json/);
  assert.equal(rd(d, '.cursor/mcp.json'), '{bad');
});

test('copilot uses servers with type stdio', () => {
  const d = ws();
  installAgent(d, 'copilot');
  assert.equal(JSON.parse(rd(d, '.vscode/mcp.json')).servers.fabric.type, 'stdio');
});

test('claude writes nothing and prints plugin commands; unknown throws', () => {
  const d = ws();
  const r = installAgent(d, 'claude');
  assert.deepEqual(r.written, []);
  assert.equal(r.printed, '/plugin marketplace add AdityaRajPurohit/getpbiwright\n/plugin install getpbiwright@getpbiwright');
  assert.throws(() => installAgent(d, 'nope'), /cursor/);
});

test('cli install: usage, unknown, all', async () => {
  const d = ws();
  let out = '', err = '';
  const ctx = { cwd: d, out: (s) => (out += s), err: (s) => (err += s) };
  assert.equal(await main(['install'], ctx), 2);
  assert.match(err, /cursor/);
  assert.equal(await main(['install', '--agent', 'nope'], ctx), 2);
  assert.equal(await main(['install', '--agent', 'all'], ctx), 0);
  assert.match(out, /wrote \.cursor\/mcp\.json/);
  assert.ok(rd(d, '.kiro/settings/mcp.json'));
});

test('user-owned MCP entry is kept and reported', () => {
  const d = ws();
  mkdirSync(join(d, '.cursor'));
  const mine = { command: 'npx', args: ['pinned@1'], env: { SECRET_TENANT: 'x' } };
  writeFileSync(join(d, '.cursor/mcp.json'), JSON.stringify({ mcpServers: { fabric: mine } }));
  const r = installAgent(d, 'cursor');
  const j = JSON.parse(rd(d, '.cursor/mcp.json'));
  assert.deepEqual(j.mcpServers.fabric, mine);
  assert.ok(j.mcpServers['powerbi-modeling']);
  assert.match(r.printed, /kept your existing fabric entry in \.cursor\/mcp\.json \(not updated\)/);
  assert.deepEqual(installAgent(d, 'cursor').written, []);
});

test('JSONC mcp config: untouched, rules still written, no throw', async () => {
  const d = ws();
  mkdirSync(join(d, '.vscode'));
  const jsonc = '{\n  // c\n  "servers": {},\n}\n';
  writeFileSync(join(d, '.vscode/mcp.json'), jsonc);
  const r = installAgent(d, 'copilot');
  assert.equal(rd(d, '.vscode/mcp.json'), jsonc);
  assert.deepEqual(r.written, ['.github/copilot-instructions.md', '.github/skills/ (10 skills)']);
  assert.match(r.printed, /not modified\. Add these servers by hand:/);
  // all: continues past a failing agent
  writeFileSync(join(d, 'GEMINI.md'), '<!-- getpbiwright:start -->\n');
  let out = '', err = '';
  const code = await main(['install', '--agent', 'all'], { cwd: d, out: (s) => (out += s), err: (s) => (err += s) });
  assert.equal(code, 1);
  assert.match(err, /error gemini: .*GEMINI\.md/);
  assert.match(out, /wrote \.kiro\/settings\/mcp\.json/);
});

test('non-object servers key is left alone', () => {
  const d = ws();
  mkdirSync(join(d, '.cursor'));
  writeFileSync(join(d, '.cursor/mcp.json'), '{"mcpServers":[]}');
  assert.match(installAgent(d, 'cursor').printed, /by hand/);
  assert.equal(rd(d, '.cursor/mcp.json'), '{"mcpServers":[]}');
});

test('CRLF + BOM files: no churn, CRLF preserved on change', () => {
  const d = ws();
  writeFileSync(join(d, 'AGENTS.md'), '\uFEFFmine\r\n');
  installAgent(d, 'codex');
  const t = rd(d, 'AGENTS.md');
  assert.ok(t.includes('\r\n') && !/[^\r]\n/.test(t));
  assert.deepEqual(installAgent(d, 'codex').written, []);
  assert.equal(rd(d, 'AGENTS.md'), t);
});

test('markers only count alone on a line; duplicates throw', () => {
  const d = ws();
  writeFileSync(join(d, 'GEMINI.md'), 'see `<!-- getpbiwright:start -->` and <!-- getpbiwright:end --> inline\n');
  installAgent(d, 'gemini');
  assert.ok(rd(d, 'GEMINI.md').startsWith('see `<!-- getpbiwright:start -->`'));
  assert.equal(rd(d, 'GEMINI.md').split('\n').filter((l) => l === '<!-- getpbiwright:start -->').length, 1);
  writeFileSync(join(d, 'GEMINI.md'), '<!-- getpbiwright:start -->\n<!-- getpbiwright:end -->\n<!-- getpbiwright:start -->\n');
  assert.throws(() => installAgent(d, 'gemini'), /GEMINI\.md/);
});

test('mcp json keeps 4-space indent; whitespace-only file is empty; id case-insensitive', () => {
  const d = ws();
  mkdirSync(join(d, '.cursor'));
  writeFileSync(join(d, '.cursor/mcp.json'), '{\n    "x": 1\n}\n');
  installAgent(d, 'CURSOR');
  assert.match(rd(d, '.cursor/mcp.json'), /\n    "x": 1,/);
  writeFileSync(join(d, '.cursor/mcp.json'), '  \n');
  installAgent(d, 'cursor');
  assert.ok(JSON.parse(rd(d, '.cursor/mcp.json')).mcpServers.fabric);
});

test('claude-md writes a CLAUDE.md block and .mcp.json, and is idempotent', () => {
  const d = mkdtempSync(join(tmpdir(), 'pbi-cm-'));
  writeFileSync(join(d, 'CLAUDE.md'), '# Mine\n');
  const r = installAgent(d, 'claude-md');
  assert.deepEqual(r.written.sort(), ['.mcp.json', 'CLAUDE.md']);
  assert.match(readFileSync(join(d, 'CLAUDE.md'), 'utf8'), /^# Mine\n[\s\S]*getpbiwright:start/);
  assert.ok(JSON.parse(readFileSync(join(d, '.mcp.json'), 'utf8')).mcpServers['powerbi-modeling']);
  assert.deepEqual(installAgent(d, 'claude-md').written, []);
});

test('removeClaudeFiles strips our CLAUDE.md block and unchanged .mcp.json entries, keeping the user\'s', () => {
  const d = ws();
  writeFileSync(join(d, 'CLAUDE.md'), ''); // init writes a template; start from our block alone
  installAgent(d, 'claude-md');
  writeFileSync(join(d, 'CLAUDE.md'), '# Mine\n\n' + rd(d, 'CLAUDE.md'));
  const changed = { command: 'npx', args: ['mine'] };
  writeFileSync(join(d, '.mcp.json'), JSON.stringify({ mcpServers: { fabric: MCP_SERVERS.fabric, 'powerbi-modeling': changed, other: { command: 'x' } } }, null, 2));
  const r = removeClaudeFiles(d);
  assert.deepEqual(r.written.sort(), ['.mcp.json', 'CLAUDE.md']);
  assert.equal(rd(d, 'CLAUDE.md'), '# Mine\n');
  assert.deepEqual(Object.keys(JSON.parse(rd(d, '.mcp.json')).mcpServers).sort(), ['other', 'powerbi-modeling']);
  assert.deepEqual(removeClaudeFiles(d).written, [], 'a second run changes nothing');
});

test('removeClaudeFiles leaves an empty CLAUDE.md when it held only our block', () => {
  const d = ws();
  writeFileSync(join(d, 'CLAUDE.md'), '');
  installAgent(d, 'claude-md');
  removeClaudeFiles(d);
  assert.ok(existsSync(join(d, 'CLAUDE.md')));
  assert.equal(rd(d, 'CLAUDE.md'), '');
});
