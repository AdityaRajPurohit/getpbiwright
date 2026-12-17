import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../cli/pbi.js';
import { readJson } from '../cli/lib/fsutil.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const run = async (argv) => {
  let out = '', err = '';
  const code = await main(argv, { cwd: process.cwd(), out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
};

test('--version prints package version', async () => {
  const r = await run(['--version']);
  assert.equal(r.code, 0);
  assert.equal(r.out.trim(), pkg.version);
});

test('help lists commands', async () => {
  const r = await run(['help']);
  assert.equal(r.code, 0);
  for (const c of ['init', 'new', 'kb', 'install', 'doctor']) assert.ok(r.out.includes(c), c);
});

test('unknown command exits 2', async () => {
  const r = await run(['nope']);
  assert.equal(r.code, 2);
  assert.ok(r.err.includes('unknown command: nope'));
});

test('bin entry auto-runs', () => {
  const r = spawnSync(process.execPath, ['cli/pbi.js', '--version'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), pkg.version);
});

test('readJson strips BOM, missing is null', () => {
  const p = join(mkdtempSync(join(tmpdir(), 'pbi-')), 'a.json');
  writeFileSync(p, '\uFEFF{"a":1}');
  assert.deepEqual(readJson(p), { a: 1 });
  assert.equal(readJson(p + '.missing'), null);
});

test('plugin bin/pbi shim exists, is packaged and executable in git', () => {
  const sh = readFileSync(new URL('../bin/pbi', import.meta.url), 'utf8');
  assert.ok(sh.startsWith('#!/bin/sh\n'));
  assert.match(sh, /exec node "\$\(dirname "\$0"\)\/\.\.\/cli\/pbi\.js" "\$@"/);
  assert.ok(pkg.files.includes('bin/'));
  const g = spawnSync('git', ['ls-files', '-s', 'bin/pbi'], { encoding: 'utf8' });
  if (g.status === 0 && g.stdout) assert.match(g.stdout, /^100755 /);
});
