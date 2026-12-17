import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initWorkspace } from '../cli/lib/workspace.js';
import { installAgent } from '../cli/lib/install.js';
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

test('codex keeps user text, one block, prints toml', () => {
  const d = ws();
  writeFileSync(join(d, 'AGENTS.md'), '# Mine\nkeep me\n');
  const r = installAgent(d, 'codex');
  installAgent(d, 'codex');
  const t = rd(d, 'AGENTS.md');
  assert.ok(t.startsWith('# Mine\nkeep me\n\n<!-- getpbiwright:start -->'));
  assert.equal(t.split('<!-- getpbiwright:start -->').length, 2);
  assert.ok(r.printed.includes('[mcp_servers.powerbi-modeling]'));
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

test('malformed mcp json throws and is not overwritten', () => {
  const d = ws();
  mkdirSync(join(d, '.cursor'));
  writeFileSync(join(d, '.cursor/mcp.json'), '{bad');
  assert.throws(() => installAgent(d, 'cursor'), /mcp\.json/);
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
  assert.equal(r.printed, '/plugin marketplace add getdatawright/getpbiwright\n/plugin install getpbiwright@getpbiwright');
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
