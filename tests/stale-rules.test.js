import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installAgent, staleRules } from '../cli/lib/install.js';
import { doctor } from '../cli/lib/doctor.js';

const ws = () => mkdtempSync(join(tmpdir(), 'pbi-stale-'));

test('fresh install is not stale; missing files are skipped', () => {
  const d = ws();
  assert.deepEqual(staleRules(d), []);
  installAgent(d, 'codex');
  installAgent(d, 'cursor');
  assert.deepEqual(staleRules(d), []);
});

test('edited managed block and old file-mode rules are reported; user text outside block is ignored', () => {
  const d = ws();
  installAgent(d, 'codex');
  const f = join(d, 'AGENTS.md');
  writeFileSync(f, 'my notes\n\n' + readFileSync(f, 'utf8').replace(/\n/, '\nOLD RULE\n'));
  installAgent(d, 'cursor');
  writeFileSync(join(d, '.cursor/rules/getpbiwright.mdc'), 'stale\n');
  const got = staleRules(d).map((x) => x.path).sort();
  assert.deepEqual(got, ['.cursor/rules/getpbiwright.mdc', 'AGENTS.md']);
  installAgent(d, 'codex');
  installAgent(d, 'cursor');
  assert.deepEqual(staleRules(d), []);
});

test('files without our markers are left alone', () => {
  const d = ws();
  writeFileSync(join(d, 'CLAUDE.md'), '# mine\n');
  assert.deepEqual(staleRules(d), []);
});

test('doctor reports stale rules with the fix command', () => {
  const d = ws();
  installAgent(d, 'gemini');
  writeFileSync(join(d, 'GEMINI.md'), readFileSync(join(d, 'GEMINI.md'), 'utf8').replace('getpbiwright:end', 'getpbiwright:end').replace(/\n/, '\nOLD\n'));
  const r = doctor({ exec: () => null, root: d, home: ws() }).find((c) => c.check === 'rules');
  assert.equal(r.status, 'warn');
  assert.match(r.detail, /GEMINI\.md.*pbi install --agent gemini/);
});
