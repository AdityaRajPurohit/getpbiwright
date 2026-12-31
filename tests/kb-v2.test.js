import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initWorkspace } from '../cli/lib/workspace.js';
import { addFact, addSource, listFacts, listSources, findFacts, buildIndex, staleFacts } from '../cli/lib/kb.js';
import { main } from '../cli/pbi.js';

const workspace = () => { const root = mkdtempSync(join(tmpdir(), 'pbi-kbv2-')); initWorkspace(root, { name: 'Test' }); return root; };

test('facts support v2 fields, defaults, validation and secret checks', () => {
  const root = workspace();
  try {
    const r = addFact(root, { type: 'open-question', subject: 'Q', source: 'user', body: 'why?', system: 'sales', evidence: 'assumption', scope: 'project', owner_role: 'analyst', date: '2026-12-20' });
    const text = readFileSync(join(root, 'kb/facts', r.file), 'utf8');
    assert.match(text, /system: sales\nevidence: assumption\nscope: project\nstatus: open\nowner_role: analyst/);
    assert.throws(() => addFact(root, { type: 'rule', subject: 'x', source: 'u', body: 'password=abc123' }), /secret/);
    assert.throws(() => addFact(root, { type: 'rule', subject: 'x', source: 'u', body: 'b', evidence: 'wrong' }), /invalid evidence/);
    assert.equal(addFact(root, { type: 'definition', subject: 'term', source: 'u', body: 'meaning' }).status, 'created');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('sources validate, write ordered frontmatter, list, and reject duplicates/secrets', () => {
  const root = workspace();
  try {
    addSource(root, { id: 'sales-sql', kind: 'sql', name: 'Sales', used_by: 'Alpha', refresh: 'daily', owner_role: 'engineer', notes: 'Read only' });
    const text = readFileSync(join(root, 'kb/sources/sales-sql.md'), 'utf8');
    assert.match(text, /^---\nid: sales-sql\nkind: sql\nname: Sales\nused_by: Alpha\nrefresh: daily\nowner_role: engineer\n---\nRead only/);
    assert.deepEqual(listSources(root), ['sales-sql.md']);
    assert.throws(() => addSource(root, { id: 'sales-sql', kind: 'sql', name: 'Again' }), /exists/);
    assert.throws(() => addSource(root, { id: 'Bad', kind: 'sql', name: 'n' }), /source id/);
    assert.throws(() => addSource(root, { id: 'secret', kind: 'sql', name: 'password=abc123' }), /secret/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('source frontmatter keeps every field empty when omitted, before notes', () => {
  const root = workspace();
  try {
    addSource(root, { id: 'stub', kind: 'sql', name: 'Stub', notes: 'Later details' });
    const text = readFileSync(join(root, 'kb/sources/stub.md'), 'utf8');
    assert.equal(text, '---\nid: stub\nkind: sql\nname: Stub\nused_by: \nrefresh: \nowner_role: \n---\nLater details\n');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('index uses KB-relative paths without absolute paths or drive letters', () => {
  const root = workspace();
  try {
    addSource(root, { id: 'sales-sql', kind: 'sql', name: 'Sales' });
    mkdirSync(join(root, 'kb/catalog'), { recursive: true });
    writeFileSync(join(root, 'kb/catalog/A.SemanticModel.md'), 'catalog');
    const index = buildIndex(root);
    assert.match(index, /- sources\/sales-sql\.md: Sales \(sql\)/);
    assert.match(index, /- catalog\/A\.SemanticModel\.md/);
    assert.doesNotMatch(index, /[A-Za-z]:[\\/]/);
    assert.doesNotMatch(index, /(?:^|\s)[\\/][^\s]+/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('kb CLI maps owner role and used by flags into source frontmatter', async () => {
  const root = workspace();
  try {
    const invoke = async (args) => main(['kb', ...args], {
      cwd: root,
      out: () => {},
      err: (message) => { throw new Error(message); },
    });
    assert.equal(await invoke(['add', '--type', 'rule', '--subject', 'Owner', '--source', 'user', '--owner-role', 'analyst', '--', 'Body']), 0);
    assert.equal(await invoke(['source', 'add', '--id', 'sales', '--kind', 'sql', '--name', 'Sales', '--used-by', 'Alpha', '--owner-role', 'engineer']), 0);
    assert.match(listFacts(root)[0].meta.owner_role, /analyst/);
    const source = readFileSync(join(root, 'kb/sources/sales.md'), 'utf8');
    assert.match(source, /used_by: Alpha/);
    assert.match(source, /owner_role: engineer/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('kb source list prints one formatted line per source', async () => {
  const root = workspace();
  try {
    addSource(root, { id: 'sales', kind: 'sql', name: 'Sales' });
    let output = '';
    const code = await main(['kb', 'source', 'list'], {
      cwd: root,
      out: (value) => { output += value; },
      err: () => {},
    });
    assert.equal(code, 0);
    assert.equal(output, 'sales (sql): Sales\n');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('kb usage includes source and new add flags', async () => {
  const root = workspace();
  try {
    let output = '';
    await main(['kb', 'add'], { cwd: root, out: () => {}, err: (value) => { output += value; } });
    assert.match(output, /\[--system ID\].*\[--evidence E\].*\[--scope S\].*\[--status S\].*\[--owner-role R\]/);
    output = '';
    await main(['kb'], { cwd: root, out: () => {}, err: (value) => { output += value; } });
    assert.match(output, /kb add\|source\|/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('recursive search covers copied hub fixture and skips binary/large files; bounded index and nested stale lookup', () => {
  const root = workspace(), fixture = mkdtempSync(join(tmpdir(), 'pbi-fixture-'));
  try {
    cpSync(new URL('./fixtures/hub-like/', import.meta.url), fixture, { recursive: true });
    mkdirSync(join(root, 'kb/schema/nested'), { recursive: true });
    mkdirSync(join(root, 'kb/catalog'), { recursive: true });
    mkdirSync(join(root, 'kb/library'), { recursive: true });
    cpSync(join(fixture, 'kb/db/schema/Tables/dbo.T.sql'), join(root, 'kb/schema/nested/dbo.T.sql'));
    writeFileSync(join(root, 'kb/schema/nested', 'dbo.T.sql'), 'NestedMarker column\nCREATE TABLE [dbo].[T](\n\t[C] [money] NULL\n)\n');
    writeFileSync(join(root, 'kb/catalog', 'm.md'), 'CatalogMarker\n');
    writeFileSync(join(root, 'kb/library', 'l.md'), 'LibraryMarker\n');
    writeFileSync(join(root, 'kb/schema', 'large.md'), 'x'.repeat(512 * 1024 + 1));
    writeFileSync(join(root, 'kb/schema', 'binary.md'), Buffer.from([0, 65]));
    assert.deepEqual(findFacts(root, 'nestedmarker'), ['schema/nested/dbo.T.sql: NestedMarker column']);
    assert.deepEqual(findFacts(root, 'catalogmarker'), ['catalog/m.md: CatalogMarker']);
    assert.deepEqual(findFacts(root, 'librarymarker'), ['library/l.md: LibraryMarker']);
    const index = buildIndex(root);
    assert.match(index, /## catalog[\s\S]*- catalog\/m\.md/);
    for (let n = 0; n < 120; n++) writeFileSync(join(root, 'kb/schema', `s${n}.md`), 'x');
    assert.ok(buildIndex(root).split('\n').length < 150);
    addFact(root, { type: 'column-meaning', subject: 'T.C', source: 'u', body: 'fact' });
    assert.deepEqual(staleFacts(root), []);
    addFact(root, { type: 'column-meaning', subject: 'T.Gone', source: 'u', body: 'fact' });
    assert.equal(staleFacts(root).length, 1);
    assert.equal(readFileSync(join(fixture, 'kb/db/schema/Tables/dbo.T.sql'), 'utf8').length > 0, true);
  } finally { rmSync(root, { recursive: true, force: true }); rmSync(fixture, { recursive: true, force: true }); }
});
