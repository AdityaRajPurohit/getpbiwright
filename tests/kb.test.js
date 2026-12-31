import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../cli/pbi.js';
import { initWorkspace } from '../cli/lib/workspace.js';
import {
  FACT_TYPES, parseFact, slugify, listFacts, addFact, touchFact, buildIndex, findFacts, staleFacts, promoteDraft,
} from '../cli/lib/kb.js';

const ws = (name = 'Acme') => {
  const d = mkdtempSync(join(tmpdir(), 'pbi-kb-'));
  initWorkspace(d, { name });
  return d;
};
const cli = async (argv, cwd) => {
  let out = '', err = '';
  const code = await main(argv, { cwd, out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
};
const STAGE = {
  type: 'use-this-source', subject: 'vw_Opportunity.StageName', source: 'query sql/stage.sql',
  body: 'Use the view; the raw table keeps stale stages.', date: '2026-12-17',
};
const FILE = '2026-12-17-vw-opportunity-stagename-use-this-source.md';

test('parseFact is CRLF-safe and strips comments; slugify handles &', () => {
  const f = parseFact('---\r\ntype: gotcha\r\nsubject: X # note\r\n---\r\nbody\r\n');
  assert.equal(f.meta.type, 'gotcha');
  assert.equal(f.meta.subject, 'X');
  assert.equal(f.body, 'body');
  assert.equal(slugify('Stock Capacity & Coverage'), 'stock-capacity-coverage');
  assert.deepEqual(FACT_TYPES.length, 9);
});

test('addFact creates, dedups case-insensitively, rejects bad input', () => {
  const d = ws();
  try {
    const r = addFact(d, STAGE);
    assert.deepEqual(r, { status: 'created', file: FILE });
    assert.match(readFileSync(join(d, 'kb/facts', FILE), 'utf8'),
      /^---\ntype: use-this-source\nsubject: vw_Opportunity.StageName\nsource: query sql\/stage.sql\nverified: 2026-12-17\n---\n/);
    assert.equal(addFact(d, { ...STAGE, subject: 'VW_OPPORTUNITY.stagename' }).status, 'exists');
    assert.throws(() => addFact(d, { ...STAGE, type: 'misc' }), /unknown fact type: misc/);
    assert.throws(() => addFact(d, { ...STAGE, subject: ' ' }));
    assert.throws(() => addFact(d, { ...STAGE, body: '' }));
    const p = addFact(d, { type: 'rule', subject: 'Stock Capacity & Coverage', source: 'user', project: 'P', body: 'b', date: '2026-12-17' });
    assert.equal(p.file, '2026-12-17-stock-capacity-coverage-rule.md');
    assert.match(readFileSync(join(d, 'kb/facts', p.file), 'utf8'), /source: user\nproject: P\nverified/);
    assert.equal(listFacts(d).length, 2);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('buildIndex, findFacts', () => {
  const d = ws();
  try {
    addFact(d, { type: 'gotcha', subject: 'G', source: 'user', body: 'watch out', date: '2026-12-17' });
    addFact(d, STAGE);
    mkdirSync(join(d, 'kb/schema'), { recursive: true });
    writeFileSync(join(d, 'kb/schema/vw_Opportunity.md'), '# vw_Opportunity\n- StageName (string)\n');
    const idx = buildIndex(d);
    assert.equal(readFileSync(join(d, 'kb/INDEX.md'), 'utf8'), idx);
    assert.ok(idx.startsWith('# KB index\n'));
    assert.match(idx, /2 facts · 1 schema objects/);
    assert.ok(idx.indexOf('## use-this-source') < idx.indexOf('## gotcha'));
    assert.ok(idx.includes(`- vw_Opportunity.StageName: Use the view; the raw table keeps stale stages. (facts/${FILE})`));
    const hits = findFacts(d, 'stagename');
    assert.equal(hits.length, 2);
    assert.ok(hits.some((l) => l === `facts/${FILE}: - vw_Opportunity.StageName: Use the view; the raw table keeps stale stages.`));
    assert.ok(hits.some((l) => l === 'schema/vw_Opportunity.md: - StageName (string)'));
    assert.deepEqual(findFacts(d, 'facts in'), []);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('staleFacts, touchFact', () => {
  const d = ws();
  try {
    addFact(d, STAGE);
    addFact(d, { type: 'rule', subject: 'free text subject', source: 'user', body: 'x', date: '2026-12-17' });
    assert.deepEqual(staleFacts(d), []);
    writeFileSync(join(d, 'kb/schema/vw_Opportunity.md'), '- Stage (string)\n');
    assert.deepEqual(staleFacts(d), [FILE]);
    writeFileSync(join(d, 'kb/schema/VW_OPPORTUNITY.md'), '- stagename (string)\n');
    writeFileSync(join(d, 'kb/schema/vw_Opportunity.md'), '- StageName (string)\n');
    assert.deepEqual(staleFacts(d), []);
    touchFact(join(d, 'kb/facts', FILE), '2027-01-02');
    assert.equal(parseFact(readFileSync(join(d, 'kb/facts', FILE), 'utf8')).meta.verified, '2027-01-02');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('promoteDraft scrubs names, numbers, project and client', () => {
  const d = ws('Acme');
  try {
    const { file } = addFact(d, { ...STAGE, project: 'Regional Performance', body: 'vw_Opportunity has 12345 rows for Acme in Regional Performance' });
    const out = promoteDraft(d, file);
    for (const s of ['vw_Opportunity', 'StageName', 'Acme', 'Regional Performance', '12345', 'stage.sql', '2026']) {
      assert.ok(!out.toLowerCase().includes(s.toLowerCase()), s);
    }
    for (const s of ['<Table>', '<Column>', '<n>', '<Project>', '<Client>', 'type: use-this-source']) assert.ok(out.includes(s), s);
    assert.ok(out.trimEnd().endsWith('<!-- review before opening a PR: scrubbing is best-effort -->'));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('pbi kb CLI', async () => {
  const d = ws();
  try {
    const add = ['kb', 'add', '--type', 'gotcha', '--subject', 'Stock Capacity & Coverage', '--source', 'user', '--', 'Beware', 'the', 'join.'];
    const r = await cli(add, d);
    assert.equal(r.code, 0);
    assert.match(r.out, /^created \d{4}-\d\d-\d\d-stock-capacity-coverage-gotcha\.md\n$/);
    const file = r.out.trim().split(' ')[1];
    const r2 = await cli(add, d);
    assert.equal(r2.out, `exists ${file}; run: pbi kb touch ${file}\n`);
    assert.equal((await cli(['kb', 'touch', file], d)).code, 0);
    assert.match((await cli(['kb', 'find', 'capacity'], d)).out, /^facts\/[\w-]+\.md: - Stock Capacity & Coverage: Beware the join\.\n$/);
    assert.match((await cli(['kb', 'index'], d)).out, /1 facts/);
    assert.equal((await cli(['kb', 'stale'], d)).code, 0);
    assert.match((await cli(['kb', 'promote', file], d)).out, /review before opening a PR/);
    assert.equal((await cli(['kb', 'add', '--type', 'gotcha', '--', 'x'], d)).code, 2);
    assert.equal((await cli(['kb', 'add', '--type', 'misc', '--subject', 's', '--source', 'u', '--', 'x'], d)).code, 1);
    assert.equal((await cli(['kb', 'bogus'], d)).code, 2);
    const out = mkdtempSync(join(tmpdir(), 'pbi-nows-'));
    const n = await cli(['kb', 'index'], out);
    assert.equal(n.code, 1);
    assert.match(n.err, /not in a getPbiWright workspace \(run pbi init\)/);
    rmSync(out, { recursive: true, force: true });
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('fix round: collisions, value validation, flag whitelist, CRLF, local date', async () => {
  const d = ws();
  try {
    const a = addFact(d, { type: 'gotcha', subject: 'Sales.Amount', source: 'user', body: 'one', date: '2026-12-17' });
    const b = addFact(d, { type: 'gotcha', subject: 'Sales Amount', source: 'user', body: 'two', date: '2026-12-17' });
    assert.notEqual(a.file, b.file);
    assert.equal(b.file, '2026-12-17-sales-amount-2-gotcha.md');
    const c = addFact(d, { type: 'gotcha', subject: 'Größe', source: 'user', body: 'x', date: '2026-12-17' });
    assert.match(c.file, /-gr-e-gotcha\.md$/);
    const e = addFact(d, { type: 'gotcha', subject: '日本', source: 'user', body: 'x', date: '2026-12-17' });
    assert.equal(e.file, '2026-12-17-fact-gotcha.md');
    assert.deepEqual(listFacts(d).map((f) => f.body).sort(), ['one', 'two', 'x', 'x']);
    for (const bad of ['Top # 10', 'a\nb', 'a\r\nb']) {
      assert.throws(() => addFact(d, { type: 'rule', subject: bad, source: 'user', body: 'x' }), /invalid subject/);
    }
    assert.throws(() => addFact(d, { type: 'rule', subject: 's', source: 'u #x', body: 'x' }), /invalid source/);
    assert.throws(() => addFact(d, { type: 'rule', subject: 's', source: 'u', project: 'p\nq', body: 'x' }), /invalid project/);
    assert.throws(() => addFact(d, { type: 'rule', subject: 's', source: 'u', body: 'x', date: '../../x' }), /invalid date/);
    const r = await cli(['kb', 'add', '--type', 'rule', '--subject', 's', '--source', 'u', '--date', '../../escaped', '--', 'x'], d);
    assert.equal(r.code, 2);
    assert.equal((await cli(['kb', 'add', '--type', 'rule', '--subject', '--source', 'u', '--', 'x'], d)).code, 2);
    assert.equal((await cli(['kb', 'add', '--type', 'rule', '--subject', 's', '--source'], d)).code, 2);
    assert.equal(listFacts(d).length, 4);
    writeFileSync(join(d, 'kb/schema/Sales.md'), '- Amount (decimal)\r\n- Qty (int)\r\n');
    assert.deepEqual(findFacts(d, 'qty'), ['schema/Sales.md: - Qty (int)']);
    // Sales.Amount resolves despite CRLF; the two non-ASCII subjects have no schema file
    assert.deepEqual(staleFacts(d), ['2026-12-17-fact-gotcha.md', '2026-12-17-gr-e-gotcha.md']);
    const now = new Date();
    const local = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    assert.ok(addFact(d, { type: 'rule', subject: 'dated', source: 'u', body: 'x' }).file.startsWith(local));
    rmSync(join(d, 'kb/INDEX.md'));
    assert.equal(addFact(d, { type: 'rule', subject: 'dated', source: 'u', body: 'x' }).status, 'exists');
    assert.match(readFileSync(join(d, 'kb/INDEX.md'), 'utf8'), /# KB index/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('findFacts: hand-written facts not in INDEX, later body lines, no duplicates', () => {
  const d = ws();
  try {
    addFact(d, STAGE);
    writeFileSync(join(d, 'kb/facts/hand.md'), '---\ntype: gotcha\nsubject: Fiscal year\n---\nStarts in July.\nUse dim_Date.FiscalQuarter for quarters.\n');
    assert.deepEqual(findFacts(d, 'fiscalquarter'), ['facts/hand.md: - Fiscal year: Starts in July.']);
    assert.equal(findFacts(d, 'stage').length, 1);
    writeFileSync(join(d, 'kb/facts/bare.md'), 'no frontmatter, mentions widget');
    assert.deepEqual(findFacts(d, 'widget'), ['facts/bare.md: - bare.md: no frontmatter, mentions widget']);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('kb add without `--` (PowerShell drops it); errors print error: and exit 1', async () => {
  const d = ws();
  try {
    const r = await cli(['kb', 'add', '--type', 'gotcha', '--subject', 'S', '--source', 'X', 'body', 'text'], d);
    assert.equal(r.code, 0, r.err);
    assert.equal(listFacts(d).find((f) => f.meta.subject === 'S').body, 'body text');
    const r2 = await cli(['kb', 'add', '--type', 'rule', '--subject', 'T', '--source', 'X', '--', 'with', 'sep'], d);
    assert.equal(r2.code, 0);
    assert.equal(listFacts(d).find((f) => f.meta.subject === 'T').body, 'with sep');
    assert.equal((await cli(['kb', 'add', '--type', 'rule', '--subject', 'U', '--x', 'y', 'body'], d)).code, 2);
    assert.equal((await cli(['kb', 'add', '--type', 'rule', '--subject', 'U', '--source', 'X'], d)).code, 2);
    const p = await cli(['kb', 'promote', 'missing.md'], d);
    assert.equal(p.code, 1); assert.equal(p.out, '');
    assert.match(p.err, /^error: no such fact file: missing\.md/);
    writeFileSync(join(d, 'kb/facts/plain.md'), 'just text\n');
    const t = await cli(['kb', 'touch', 'plain.md'], d);
    assert.equal(t.code, 1); assert.equal(t.out, '');
    assert.match(t.err, /^error: no frontmatter/);
    assert.equal(readFileSync(join(d, 'kb/facts/plain.md'), 'utf8'), 'just text\n');
  } finally { rmSync(d, { recursive: true, force: true }); }
});
