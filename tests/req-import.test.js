import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ws, cli, adoXlsx } from './req-helpers.js';
import { listReqs, readAudit, reqDir, validate } from '../cli/lib/req.js';
import { planImport, applyImport, itemsFromText, similarity } from '../cli/lib/req-import.js';
import { parseCsv, readXlsx } from '../cli/lib/table.js';

const dir = (d) => reqDir(d, 'Sales');
const inbox = (d, name, content) => writeFileSync(join(dir(d), 'inbox', name), content);
const STORY = `ID: 4711
Title: Sales by channel
URL: https://dev.example.com/items/4711

As a sales manager I want revenue split by channel so that I can compare web and store.

## Acceptance criteria
- Channel slicer
- Totals match finance`;

test('pasted story: proposal first, apply writes, original moved unmodified + audited', async () => {
  const d = ws();
  inbox(d, 'story.md', STORY);
  const dry = await cli(['req', 'import'], d);
  assert.equal(dry.code, 0, dry.err);
  assert.match(dry.out, /\[1\] new: Sales by channel \(4711\)/);
  assert.equal(listReqs(dir(d)).length, 0, 'dry run writes nothing');
  assert.ok(existsSync(join(dir(d), 'inbox', 'story.md')));
  const r = await cli(['req', 'import', '--apply', '--session', 's9'], d);
  assert.match(r.out, /story\.md: new REQ-001; moved to processed\//);
  const q = listReqs(dir(d))[0];
  assert.equal(q.meta.external_ref, '4711');
  assert.equal(q.meta.external_url, 'https://dev.example.com/items/4711');
  assert.equal(q.meta.source, 'inbox:story.md');
  assert.equal(q.sections['Original request'], STORY);
  assert.equal(q.sections['Acceptance criteria'], '- Channel slicer\n- Totals match finance');
  assert.deepEqual(readdirSync(join(dir(d), 'inbox')), ['.gitkeep']);
  const moved = readdirSync(join(dir(d), 'processed')).find((f) => f.endsWith('-story.md'));
  assert.equal(readFileSync(join(dir(d), 'processed', moved), 'utf8'), STORY);
  const imp = readAudit(dir(d)).find((e) => e.type === 'import');
  assert.equal(imp.req_id, 'REQ-001');
  assert.equal(imp.old, 'inbox/story.md');
  assert.match(imp.reason, /^sha256 [0-9a-f]{64}/);
  assert.equal(imp.session, 's9');
  assert.deepEqual(validate(d).errors, []);
});

test('same story imported twice (same external_ref) is a duplicate; changed body is a change', async () => {
  const d = ws();
  inbox(d, 'a.md', STORY);
  applyImport(d, {});
  inbox(d, 'again.md', STORY);
  const p = planImport(d, {}).plan[0].items[0];
  assert.deepEqual([p.kind, p.target], ['duplicate', 'REQ-001']);
  applyImport(d, {});
  assert.equal(listReqs(dir(d)).length, 1);
  inbox(d, 'edited.md', STORY.replace('web and store', 'web, store and partners'));
  const c = planImport(d, {}).plan[0].items[0];
  assert.deepEqual([c.kind, c.target], ['change', 'REQ-001']);
  const r = applyImport(d, {});
  assert.match(r.results[0], /change REQ-001 v2/);
  const q = listReqs(dir(d));
  assert.equal(q.length, 1);
  assert.equal(q[0].meta.version, '2');
  assert.match(q[0].sections['Original request'], /partners/);
  assert.match(q[0].history, /re-import of 4711/);
  assert.ok(readAudit(dir(d)).some((e) => e.type === 'change' && e.field === 'Original request'));
  assert.deepEqual(validate(d).errors, []);
});

test('similar text without a ref is a possible duplicate and stays in the inbox', () => {
  const d = ws();
  inbox(d, 'a.md', 'Revenue by channel report with a channel slicer for web and store sales.');
  applyImport(d, {});
  inbox(d, 'b.txt', 'Revenue by channel report with a channel slicer for web and store sales, please.');
  assert.equal(planImport(d, {}).plan[0].items[0].kind, 'possible-duplicate');
  const r = applyImport(d, {});
  assert.match(r.results[0], /possible duplicate of REQ-001 skipped; kept in inbox/);
  assert.ok(existsSync(join(dir(d), 'inbox', 'b.txt')));
  applyImport(d, { includePossible: true });
  assert.equal(listReqs(dir(d)).length, 2);
  assert.ok(similarity('a b c', '') === 0);
});

test('csv and Excel-style xlsx: one item per row, columns kept verbatim, batch duplicates caught', () => {
  const d = ws();
  inbox(d, 'items.csv', 'ID;Title;Description;State\n101;Margin KPI;"Show margin %, ""gross"" only";Active\n102;Stock card;Stock on hand;New\n101;Margin KPI;dup row;Active\n');
  writeFileSync(join(dir(d), 'inbox', 'jira.xlsx'), adoXlsx([
    ['Issue key', 'Summary', 'Description', '', 'Acceptance Criteria'],
    ['ABC-7', 'Return rate', 'Returns / sales by month', '', '- monthly\n- by store'],
    [9001, 'Numeric id story', 'Body & more <ok>', '', ''],
  ]));
  const { plan } = planImport(d, {});
  const csv = plan.find((f) => f.file.endsWith('items.csv')).items;
  assert.deepEqual(csv.map((i) => i.kind), ['new', 'new', 'duplicate']);
  assert.equal(csv[0].item.original, 'ID: 101\nTitle: Margin KPI\nDescription: Show margin %, "gross" only\nState: Active');
  const xl = plan.find((f) => f.file.endsWith('jira.xlsx')).items;
  assert.deepEqual(xl.map((i) => i.item.external_ref), ['ABC-7', '9001']);
  assert.equal(xl[0].item.acceptance, '- monthly\n- by store');
  assert.equal(xl[1].item.original, 'Issue key: 9001\nSummary: Numeric id story\nDescription: Body & more <ok>');
  const r = applyImport(d, {});
  assert.equal(listReqs(dir(d)).length, 4);
  assert.ok(r.results.every((l) => /moved to processed/.test(l)), r.results.join('\n'));
  // The status column of a tracker never sets our status.
  assert.ok(listReqs(dir(d)).every((q) => q.meta.status === 'New'));
});

test('same file name imported twice in one second keeps both originals', () => {
  const d = ws();
  inbox(d, 'story.md', 'Title: One\n\nFirst story about stock cover.');
  applyImport(d, {});
  inbox(d, 'story.md', 'Title: Two\n\nSecond story about return rates.');
  applyImport(d, {});
  const kept = readdirSync(join(dir(d), 'processed')).filter((f) => f.endsWith('.md')).map((f) => readFileSync(join(dir(d), 'processed', f), 'utf8'));
  assert.equal(kept.length, 2);
  assert.ok(kept.some((t) => /First/.test(t)) && kept.some((t) => /Second/.test(t)));
});

test('credentials in an inbox file are refused and the file stays', () => {
  const d = ws();
  inbox(d, 'bad.md', 'Connect to the warehouse with password=Sup3rSecret!');
  assert.equal(planImport(d, {}).plan[0].items[0].kind, 'refused');
  applyImport(d, {});
  assert.equal(listReqs(dir(d)).length, 0);
  assert.ok(existsSync(join(dir(d), 'inbox', 'bad.md')));
});

test('table readers and text parsing edge cases', () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x\ny",2\r\n'), [['a', 'b'], ['x\ny', '2']]);
  assert.deepEqual(readXlsx(adoXlsx([['Title', '', 'C'], ['Hi', '', 3]])), [['Title', '', 'C'], ['Hi', '', '3']]);
  assert.throws(() => readXlsx(Buffer.from('not a zip')), /not a zip/);
  const [i] = itemsFromText('# Faster refresh\n\nThe model must refresh in under 10 minutes.');
  assert.equal(i.title, 'Faster refresh');
  assert.equal(i.external_ref, undefined);
});
