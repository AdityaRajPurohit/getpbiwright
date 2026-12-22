import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readText } from '../cli/lib/fsutil.js';
import { AGENTS, MCP_SERVERS, renderAdapter, tomlString, tomlMultiline } from '../cli/lib/agents.js';
import { checkDrift } from '../scripts/build-rules.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('generated files are current (no drift)', () => {
  assert.deepEqual(checkDrift(root), []);
});

test('cursor adapter has frontmatter', () => {
  assert.ok(renderAdapter('cursor', 'X').startsWith('---\ndescription: getPbiWright lean Power BI mode\nalwaysApply: true\n---'));
});

test('block adapters are marker-wrapped with one trailing newline', () => {
  const out = renderAdapter('codex', 'X');
  assert.equal(out, '<!-- getpbiwright:start -->\nX\n<!-- getpbiwright:end -->\n');
});

test('file adapters end with exactly one newline', () => {
  assert.equal(renderAdapter('windsurf', 'X\n\n'), 'X\n');
});

test('agents table matches the contract', () => {
  assert.deepEqual(Object.keys(AGENTS), ['claude', 'claude-md', 'codex', 'cursor', 'copilot', 'gemini', 'windsurf', 'kiro', 'cline', 'opencode', 'qoder', 'antigravity']);
  assert.equal(AGENTS.claude.rulesPath, null);
  assert.equal(AGENTS.copilot.mcp.key, 'servers');
  assert.equal(AGENTS.windsurf.verified, false);
  assert.equal(AGENTS.codex.verified, true);
});

test('every skill has name = folder and a description', () => {
  const dirs = readdirSync(join(root, 'skills'));
  assert.equal(dirs.length, 10);
  for (const d of dirs) {
    const t = readText(join(root, 'skills', d, 'SKILL.md')).replace(/\r\n/g, '\n');
    const m = t.match(/^---\nname: (.+)\ndescription: (.+)\n---\n/);
    assert.ok(m, d);
    assert.equal(m[1], d);
    assert.ok(m[2].trim().length > 0);
  }
});

test('MCP fabric args are exact', () => {
  assert.deepEqual(MCP_SERVERS.fabric.args, ['-y', '@microsoft/fabric-mcp@latest', 'server', 'start', '--mode', 'all']);
  assert.deepEqual(MCP_SERVERS['powerbi-modeling'].args, ['-y', '@microsoft/powerbi-modeling-mcp@latest', '--start']);
});

test('rules file is lean and names the kb commands', () => {
  const t = readText(join(root, 'rules', 'getpbiwright.md'));
  assert.ok(t.split('\n').length <= 80);
  assert.ok(t.includes('pbi kb find') && t.includes('pbi kb add'));
  assert.ok(t.includes('pbi req') && t.includes('--evidence') && t.includes('verbatim'));
});

test('TOML escaping', () => {
  assert.equal(tomlMultiline('a\\b """ c'), '"""a\\\\b \\"\\"\\" c"""');
  assert.equal(tomlString('say "hi" \\'), '"say \\"hi\\" \\\\"');
});

test('rules and pbi-wrap handle kb add duplicates via kb touch', () => {
  assert.ok(readText(join(root, 'rules', 'getpbiwright.md')).includes('pbi kb touch <file>'));
  assert.ok(readText(join(root, 'skills', 'pbi-wrap', 'SKILL.md')).includes('pbi kb touch <file>'));
});

test('rules steer model edits to the MCP even with Desktop closed, and cover report references', () => {
  const t = readText(join(root, 'rules', 'getpbiwright.md'));
  assert.ok(t.includes('ListLocalInstances') && t.includes('ConnectFolder'));
  assert.ok(t.includes('Never edit model files while Desktop has the project open'));
  assert.ok(t.includes('`.Report` folder for the old name'));
});
