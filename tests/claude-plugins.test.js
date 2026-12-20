import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installSkills } from '../cli/lib/claude-plugins.js';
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
