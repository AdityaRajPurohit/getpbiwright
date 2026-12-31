import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../cli/pbi.js';
import { findWorkspace, readSettings, initWorkspace, newProject } from '../cli/lib/workspace.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'pbi-ws-'));
const cli = async (argv, cwd) => {
  let out = '', err = '';
  const code = await main(argv, { cwd, out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
};

test('initWorkspace creates template, never overwrites', () => {
  const d = tmp();
  try {
    const r = initWorkspace(d, { name: 'Acme' });
    assert.equal(JSON.parse(readFileSync(join(d, 'pbi-workspace.json'), 'utf8')).name, 'Acme');
    for (const p of ['AGENTS.md', 'CLAUDE.md', 'kb/INDEX.md', 'kb/facts/.gitkeep', 'kb/schema/.gitkeep',
      'projects/_template/NOTES.md', 'projects/_template/model/.gitkeep', 'projects/_template/report/.gitkeep',
      'projects/_template/requirements/README.md', 'projects/_template/requirements/inbox/.gitkeep',
      'projects/_template/requirements/processed/.gitkeep', 'projects/_template/requirements/impact/.gitkeep', 'projects/_template/sql/.gitkeep', 'theme/.gitkeep',
      '_archive/.gitkeep', '.gitignore']) {
      assert.ok(existsSync(join(d, p)), p);
      assert.ok(r.created.includes(p), p);
    }
    assert.match(readFileSync(join(d, 'AGENTS.md'), 'utf8'), /Acme/);
    writeFileSync(join(d, 'AGENTS.md'), 'edited');
    const r2 = initWorkspace(d, { name: 'Acme' });
    assert.deepEqual(r2.created, []);
    assert.ok(r2.skipped.includes('AGENTS.md'));
    assert.equal(readFileSync(join(d, 'AGENTS.md'), 'utf8'), 'edited');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('name with quote still gives valid JSON', () => {
  const d = tmp();
  try {
    initWorkspace(d, { name: 'A "B"' });
    assert.equal(readSettings(d).name, 'A "B"');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('name with $& and $$ is inserted literally', () => {
  const d = tmp();
  try {
    initWorkspace(d, { name: 'A$&B$$C' });
    for (const f of ['AGENTS.md', 'CLAUDE.md']) assert.ok(readFileSync(join(d, f), 'utf8').includes('A$&B$$C'), f);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('findWorkspace walks up; null without marker', () => {
  const d = tmp();
  try {
    initWorkspace(d, { name: 'Acme' });
    const deep = join(d, 'projects', 'X', 'model');
    mkdirSync(deep, { recursive: true });
    assert.equal(findWorkspace(deep), d);
    assert.equal(findWorkspace(tmp()), null);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('newProject copies template, rejects dupes and bad names', () => {
  const d = tmp();
  try {
    initWorkspace(d, { name: 'Acme' });
    const n = 'Stock Capacity & Coverage Dashboard';
    const p = newProject(d, n);
    assert.equal(p, join(d, 'projects', n));
    assert.ok(existsSync(join(p, 'NOTES.md')));
    assert.throws(() => newProject(d, n), /project exists/);
    for (const bad of ['a/b', 'a\\b', 'a:b', 'a*b', 'a?b', 'a"b', 'a<b', 'a>b', 'a|b', '', '  ', '.', '..'])
      assert.throws(() => newProject(d, bad), Error, JSON.stringify(bad));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('readSettings: BOM and defaults', () => {
  const d = tmp();
  try {
    writeFileSync(join(d, 'pbi-workspace.json'), '\uFEFF{"name":"Z"}');
    assert.deepEqual(readSettings(d), { name: 'Z', level: 'full', db: null });
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('CLI init and new', async () => {
  const d = tmp();
  try {
    const r = await cli(['init', '--name', 'Acme'], d);
    assert.equal(r.code, 0);
    assert.match(r.out, /created pbi-workspace\.json/);
    const r2 = await cli(['init'], d);
    assert.match(r2.out, /skipped AGENTS\.md/);
    const n = await cli(['new', 'Sales'], d);
    assert.equal(n.code, 0);
    assert.equal(n.out.trim(), join(d, 'projects', 'Sales'));
    const bad = await cli(['new', 'a/b'], d);
    assert.equal(bad.code, 1);
    const out = await cli(['new', 'Sales'], tmp());
    assert.equal(out.code, 1);
    assert.equal(out.err.trim(), 'not in a getPbiWright workspace (run pbi init)');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('init and new project reuse an existing Projects/ instead of adding projects/ beside it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pbi-ws-'));
  mkdirSync(join(dir, 'Projects', 'Alpha'), { recursive: true });
  initWorkspace(dir, { name: 'x' });
  newProject(dir, 'Beta');
  // On a case-sensitive disk a second projects/ would show up here; on others this still checks the paths.
  assert.deepEqual(readdirSync(dir).filter((n) => n.toLowerCase() === 'projects'), ['Projects']);
  assert.ok(existsSync(join(dir, 'Projects', '_template')));
  assert.ok(existsSync(join(dir, 'Projects', 'Beta')));
  rmSync(dir, { recursive: true, force: true });
});
