import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, ws } from './req-helpers.js';
import { AGENTS } from '../cli/lib/agents.js';
import { skillNames, staleSkills, writeSkills } from '../cli/lib/agent-skills.js';
import { installAgent } from '../cli/lib/install.js';
import { FEATURES, TOOLS, END, START, withFeatures } from '../scripts/features.js';

const rd = (d, p) => readFileSync(join(d, p), 'utf8');
const row = (id) => FEATURES.find(([k]) => k === id)[2];

test('feature matrix: every supported agent has a column, and the README holds the current table', () => {
  assert.deepEqual(TOOLS.map(([id]) => id).sort(), Object.keys(AGENTS).filter((a) => a !== 'claude-md').sort());
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(readme.includes(START) && readme.includes(END));
  assert.equal(withFeatures(readme), readme, 'run npm run build:rules');
});

test('feature matrix: the ticks match what pbi install writes', () => {
  for (const [id] of TOOLS.filter(([t]) => t !== 'claude')) {
    const d = ws();
    const r = installAgent(d, id);
    const a = AGENTS[id];
    assert.equal(row('rules')[id] === 'yes', existsSync(join(d, a.rulesPath)), `${id} rules`);
    assert.equal(row('skills')[id] === 'yes', skillNames().every((n) => existsSync(join(d, a.skills, n, 'SKILL.md'))), `${id} skills`);
    const mcp = Boolean(a.mcp) && rd(d, a.mcp.path).includes('powerbi-modeling');
    assert.equal(row('mcp')[id], mcp ? 'yes' : 'hand', `${id} mcp`);
    if (!mcp) assert.match(r.printed, /powerbi-modeling/, `${id} prints the settings to paste`);
    for (const k of ['band', 'cost', 'reminder']) assert.notEqual(row(k)[id], 'yes', `${id} ${k}`);
    assert.deepEqual(installAgent(d, id).written, [], `${id}: a second install changes nothing`);
  }
});

test('skills: ours are refreshed, edited and foreign ones are left alone, removed ones come back', async () => {
  const d = ws(), dir = '.agents/skills';
  assert.deepEqual(staleSkills(d), [], 'no folder: nothing to report');
  mkdirSync(join(d, dir, 'pbi-new'), { recursive: true });
  writeFileSync(join(d, dir, 'pbi-new/SKILL.md'), 'my own skill\n');
  assert.deepEqual(staleSkills(d), [], "a folder with only the user's skills is not ours");
  const r = writeSkills(d, dir);
  assert.equal(r.written.length, skillNames().length - 1);
  assert.deepEqual(r.kept, [`${dir}/pbi-new/SKILL.md`]);
  assert.deepEqual(staleSkills(d), []);
  // A file from an older version: its own hash fits, its text differs.
  const { createHash } = await import('node:crypto');
  const old = '---\nname: pbi-req\ndescription: old\n---\n\nold text\n';
  const mark = (t) => `${t}\n<!-- installed by getpbiwright ${createHash('sha256').update(t).digest('hex').slice(0, 12)}: edit this file and pbi update leaves it alone -->\n`;
  writeFileSync(join(d, dir, 'pbi-req/SKILL.md'), mark(old).replace(/\n/g, '\r\n'));
  writeFileSync(join(d, dir, 'pbi-save/SKILL.md'), rd(d, `${dir}/pbi-save/SKILL.md`).replace('---\n\n', '---\n\nMy extra line.\n'));
  rmSync(join(d, dir, 'pbi-wrap'), { recursive: true });
  assert.deepEqual(staleSkills(d), [dir]);
  const again = writeSkills(d, dir);
  assert.deepEqual(again.written.map((p) => p.split('/')[2]), ['pbi-req', 'pbi-wrap']);
  assert.match(rd(d, `${dir}/pbi-save/SKILL.md`), /My extra line/);
});

test('pbi install --no-skills leaves skills out; pbi update refreshes only what is there', async () => {
  const d = ws();
  assert.equal((await cli(['install', '--agent', 'opencode', '--no-skills'], d)).code, 0);
  assert.equal(existsSync(join(d, '.agents')), false);
  assert.deepEqual(staleSkills(d), [], 'the choice is remembered');
  writeFileSync(join(d, 'AGENTS.md'), rd(d, 'AGENTS.md').replace(/(<!-- getpbiwright:start -->\n)/, '$1old line\n'));
  const { staleRules } = await import('../cli/lib/install.js');
  assert.equal(staleRules(d)[0].path, 'AGENTS.md');
  installAgent(d, staleRules(d)[0].agent, { rulesOnly: true });
  assert.deepEqual(staleRules(d), []);
  assert.equal(existsSync(join(d, '.codex')), false, 'AGENTS.md is shared: OpenCode does not get Codex files');
});

test('codex: project config gets our servers once; other settings and odd files are kept', () => {
  const d = ws(), f = join(d, '.codex/config.toml');
  mkdirSync(join(d, '.codex'));
  writeFileSync(f, 'model = "x"\n\n[mcp_servers.fabric]\ncommand = "mine"\n\n[mcp_servers.fabric.env]\nA = "1"\n');
  installAgent(d, 'codex');
  const t = rd(d, '.codex/config.toml');
  assert.ok(t.startsWith('model = "x"\n') && t.includes('command = "mine"'));
  assert.equal(t.match(/^\[mcp_servers\.fabric\]/gm).length, 1);
  assert.equal(t.match(/^\[mcp_servers\.powerbi-modeling\]/gm).length, 1);
  for (const odd of ['mcp_servers = { a = { command = "x" } }\n', 'mcp_servers.a.command = "x"\n', 'x = """\nopen\n']) {
    writeFileSync(f, odd);
    assert.match(installAgent(d, 'codex').printed, /not modified/);
    assert.equal(rd(d, '.codex/config.toml'), odd);
  }
});

test('pbi update from 0.3.3: agents set up before skills existed get them, and only theirs', async () => {
  const d = ws();
  for (const a of ['copilot', 'gemini']) installAgent(d, a);
  for (const p of ['.github/skills', '.agents']) rmSync(join(d, p), { recursive: true });
  assert.deepEqual(staleSkills(d).sort(), ['.agents/skills', '.github/skills']);
  const { default: update } = await import('../cli/commands/update.js');
  const out = [];
  const code = update([], { cwd: d, home: join(d, 'no-home'), exec: () => null, run: () => { throw new Error('no claude'); }, out: (s) => out.push(s), err: (s) => out.push(s) });
  assert.equal(code, 0, out.join(''));
  assert.ok(existsSync(join(d, '.github/skills/pbi-req/SKILL.md')) && existsSync(join(d, '.agents/skills/pbi-req/SKILL.md')));
  assert.equal(existsSync(join(d, '.kiro')), false);
  assert.deepEqual(staleSkills(d), []);
});

test('doctor sends stale rules to pbi update, never to another agent that shares AGENTS.md', async () => {
  const d = ws();
  installAgent(d, 'opencode');
  writeFileSync(join(d, 'AGENTS.md'), rd(d, 'AGENTS.md').replace(/(<!-- getpbiwright:start -->\n)/, '$1old line\n'));
  const r = await cli(['doctor'], d);
  const line = (r.out + r.err).split('\n').find((l) => /out of date: AGENTS\.md/.test(l));
  assert.match(line ?? r.out, /out of date: AGENTS\.md; run: pbi update/);
  assert.doesNotMatch(r.out, /install --agent codex/);
});
