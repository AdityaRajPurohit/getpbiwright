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
  assert.equal(slugify('RM Capacity & Coverage'), 'rm-capacity-coverage');
  assert.deepEqual(FACT_TYPES.length, 6);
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
    const p = addFact(d, { type: 'rule', subject: 'RM Capacity & Coverage', source: 'user', project: 'P', body: 'b', date: '2026-12-17' });
    assert.equal(p.file, '2026-12-17-rm-capacity-coverage-rule.md');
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
    assert.ok(hits.some((l) => l.startsWith('INDEX.md: - vw_Opportunity.StageName')));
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
    const { file } = addFact(d, { ...STAGE, project: 'Originator Performance', body: 'vw_Opportunity has 12345 rows for Acme in Originator Performance' });
    const out = promoteDraft(d, file);
    for (const s of ['vw_Opportunity', 'StageName', 'Acme', 'Originator Performance', '12345', 'stage.sql', '2026']) {
      assert.ok(!out.toLowerCase().includes(s.toLowerCase()), s);
    }
    for (const s of ['<Table>', '<Column>', '<n>', '<Project>', '<Client>', 'type: use-this-source']) assert.ok(out.includes(s), s);
    assert.ok(out.trimEnd().endsWith('<!-- review before opening a PR: scrubbing is best-effort -->'));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('pbi kb CLI', async () => {
  const d = ws();
  try {
    const add = ['kb', 'add', '--type', 'gotcha', '--subject', 'RM Capacity & Coverage', '--source', 'user', '--', 'Beware', 'the', 'join.'];
    const r = await cli(add, d);
    assert.equal(r.code, 0);
    assert.match(r.out, /^created \d{4}-\d\d-\d\d-rm-capacity-coverage-gotcha\.md\n$/);
    const file = r.out.trim().split(' ')[1];
    const r2 = await cli(add, d);
    assert.equal(r2.out, `exists ${file}; run: pbi kb touch ${file}\n`);
    assert.equal((await cli(['kb', 'touch', file], d)).code, 0);
    assert.match((await cli(['kb', 'find', 'capacity'], d)).out, /INDEX\.md: - RM Capacity & Coverage: Beware the join\./);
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
