import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ws, cli } from './req-helpers.js';
import { exportReqs, listReqs, reqDir, validate } from '../cli/lib/req.js';

test('uses reports pages and dependent measures from a copied fixture', async () => {
  const root = ws();
  cpSync(new URL('./fixtures/two-reports/', import.meta.url), join(root, 'projects', 'Sales'), { recursive: true });
  const r = await cli(['uses', 'Sales[Margin]'], root);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'Sales[Margin] in Sales\nReports (2)\n  Finance: Overview\n  Overview: Overview\nMeasures (1)\n  Sales[Margin %]\nNot checked: relationships, roles, calculated tables, calculation groups and reports outside this project.\n');
  const j = await cli(['uses', 'Sales[Margin %]', '--json'], root);
  assert.equal(JSON.parse(j.out).project, 'Sales');
  assert.equal((await cli(['uses', '--bad'], root)).code, 2);
});

test('uses: a name split by the shell is joined, nothing found and no object are said plainly', async () => {
  const root = ws();
  cpSync(new URL('./fixtures/two-reports/', import.meta.url), join(root, 'projects', 'Sales'), { recursive: true });
  assert.match((await cli(['uses', 'Sales[Margin', '%]'], root)).out, /^Sales\[Margin %\] in Sales\n/);
  assert.match((await cli(['uses', 'Region[Name]'], root)).out, /No report page or measure uses it\./);
  const none = await cli(['uses'], root);
  assert.equal(none.code, 2);
  assert.match(none.err, /usage: pbi uses <object>/);
  assert.match((await cli(['uses', '--help'], root)).out, /usage: pbi uses <object>/);
});

test('a Report column is imported, updated on re-import and exported; an unknown name never stops the import', async () => {
  const root = ws();
  cpSync(new URL('./fixtures/two-reports/', import.meta.url), join(root, 'projects', 'Sales'), { recursive: true });
  const inbox = (name, text) => { const d = join(reqDir(root, 'Sales'), 'inbox'); mkdirSync(d, { recursive: true }); writeFileSync(join(d, name), text); };
  const report = () => listReqs(reqDir(root, 'Sales')).map((r) => r.meta.report);
  inbox('a.csv', 'ID,Title,Report\n1,Add a margin card,finance\n2,Sort regions by name,"Overview, Finance"\n3,Explain the totals row,Weekly pack\n');
  assert.match((await cli(['req', 'import'], root)).out, /report "Weekly pack" not found in Sales, left empty/);
  assert.equal((await cli(['req', 'import', '--apply'], root)).code, 0);
  assert.deepEqual(report(), ['Finance', 'Overview, Finance', '']);
  assert.match(listReqs(reqDir(root, 'Sales'))[2].sections['Original request'], /Report: Weekly pack/);
  inbox('b.csv', 'ID,Title,Report\n1,Add a margin card on top,Overview\n2,Sort regions by name please,Gone\n');
  assert.equal((await cli(['req', 'import', '--apply'], root)).code, 0);
  assert.deepEqual(report(), ['Overview', 'Overview, Finance', '']);
  assert.deepEqual(validate(root).errors, []);
  exportReqs(root, 'Sales', 'csv');
  const [head, first] = readFileSync(join(reqDir(root, 'Sales'), 'export', 'requirements.csv'), 'utf8').replace(/^\uFEFF/, '').split('\n').map((l) => l.split(','));
  assert.equal(first[head.indexOf('report')], 'Overview');
  assert.equal(head.indexOf('report'), head.indexOf('kind') + 1);
});
