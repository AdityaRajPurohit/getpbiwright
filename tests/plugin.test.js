import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { MCP_SERVERS, MARKETPLACE } from '../cli/lib/agents.js';

const rd = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const pkg = rd('../package.json');
const plugin = rd('../.claude-plugin/plugin.json');
const market = rd('../.claude-plugin/marketplace.json');

test('plugin.json matches package version and brings only fabric (powerbi-authoring brings powerbi-modeling)', () => {
  assert.equal(plugin.name, 'getpbiwright');
  assert.equal(plugin.version, pkg.version);
  assert.deepEqual(plugin.mcpServers, { fabric: MCP_SERVERS.fabric });
});

test('plugin.json relies on default skills/ and hooks/ discovery', () => {
  assert.ok(!('skills' in plugin));
  assert.ok(!('hooks' in plugin));
});

test('every skills/* dir has SKILL.md', () => {
  const dirs = readdirSync(new URL('../skills/', import.meta.url), { withFileTypes: true }).filter((d) => d.isDirectory());
  assert.ok(dirs.length > 0);
  for (const d of dirs) assert.ok(existsSync(new URL(`../skills/${d.name}/SKILL.md`, import.meta.url)), d.name);
});

test('marketplace lists getpbiwright and powerbi-authoring', () => {
  const by = Object.fromEntries(market.plugins.map((p) => [p.name, p]));
  assert.equal(by.getpbiwright.source, './');
  assert.deepEqual(by['powerbi-authoring'].source, { source: 'git-subdir', url: 'https://github.com/microsoft/skills-for-fabric.git', path: 'plugins/powerbi-authoring' });
});

test('hooks/hooks.json wires the 4 events to existing scripts', () => {
  const h = rd('../hooks/hooks.json');
  assert.deepEqual(Object.keys(h.hooks).sort(), ['PreToolUse', 'SessionStart', 'Stop', 'UserPromptSubmit']);
  for (const groups of Object.values(h.hooks)) for (const g of groups) for (const { command } of g.hooks) {
    const m = command.match(/\$\{CLAUDE_PLUGIN_ROOT\}\/(hooks\/[\w-]+\.js)/);
    assert.ok(m, command);
    assert.ok(existsSync(new URL(`../${m[1]}`, import.meta.url)), m[1]);
  }
});

test('marketplace name matches MARKETPLACE used in the Claude install line', () => {
  assert.equal(market.name, MARKETPLACE);
});
