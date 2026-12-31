import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { ws, cli } from './req-helpers.js';
import { listReports, siblings, reportsOf, usesOf } from '../cli/lib/reports.js';
import { addReq, setReport, listReqs, reqDir, validate, readAudit, logReq } from '../cli/lib/req.js';

const put = (root, files) => {
  for (const [rel, body] of Object.entries(files)) {
    const f = join(root, 'projects', 'Sales', rel);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, typeof body === 'string' ? body : JSON.stringify(body));
  }
};
const pbir = (path) => ({ datasetReference: path ? { byPath: { path } } : { byConnection: { connectionString: 'x' } } });
const field = (Entity, Property) => ({ field: { Measure: { Expression: { SourceRef: { Entity } }, Property } } });
const page = (report, id, displayName, ...fields) => ({
  [`${report}/definition/pages/${id}/page.json`]: { name: id, displayName },
  ...Object.fromEntries(fields.map((f, i) => [`${report}/definition/pages/${id}/visuals/v${i}/visual.json`, { visual: { query: f } }])),
});
const MODEL = [
  'table Sales',
  '\tmeasure Revenue = SUM(Sales[Amount])',
  '\tmeasure Margin = [Revenue] * 0.2',
  "\tmeasure 'Margin %' = DIVIDE([Margin], [Revenue])",
  '\tmeasure Note = "[Margin]"',
  '\tcolumn Amount',
  '\t\tdataType: double',
  '',
].join('\n');

const twoReports = () => {
  const root = ws();
  put(root, {
    'model/Sales.SemanticModel/definition/tables/Sales.tmdl': MODEL,
    'report/Overview.Report/definition.pbir': pbir('../../model/Sales.SemanticModel'),
    'report/Finance.Report/definition.pbir': pbir('../../model/Sales.SemanticModel'),
    ...page('report/Overview.Report', 'p1', 'Overview', field('Sales', 'Margin')),
    ...page('report/Overview.Report', 'p2', 'Detail', field('Sales', 'Revenue')),
    ...page('report/Finance.Report', 'p1', 'Overview', field('Sales', 'Margin %')),
  });
  return root;
};

test('reports are found with their model; archives, empty folders and copies in model/ are not extra reports', () => {
  const root = twoReports();
  put(root, {
    'model/overview.Report/definition.pbir': pbir('../Sales.SemanticModel'),
    '_archive/Old.Report/definition.pbir': pbir(null),
    'report/Thin.Report/definition.pbir': pbir(null),
    'report/Empty.Report/notes.txt': 'x',
  });
  assert.deepEqual(listReports(root, 'Sales'), [
    { name: 'Finance', path: 'report/Finance.Report', model: 'model/Sales.SemanticModel' },
    { name: 'Overview', path: 'report/Overview.Report', model: 'model/Sales.SemanticModel' },
    { name: 'Thin', path: 'report/Thin.Report', model: null },
  ]);
  assert.deepEqual(siblings(listReports(root, 'Sales'), 'Overview'), ['Finance']);
  assert.deepEqual(siblings(listReports(root, 'Sales'), 'Thin'), []);
});

test('the report Desktop saves beside a model is not a report of the project once report/ has one', () => {
  const root = twoReports();
  put(root, { 'model/Sales.Report/definition.pbir': pbir('../Sales.SemanticModel') });
  assert.deepEqual(listReports(root, 'Sales').map((r) => r.name), ['Finance', 'Overview']);
  const only = ws();
  put(only, { 'model/Sales.Report/definition.pbir': pbir('../Sales.SemanticModel') });
  assert.deepEqual(listReports(only, 'Sales').map((r) => r.name), ['Sales']);
});

test('a report on a published model is matched to the copy in this folder by name', () => {
  const root = twoReports();
  const thin = (name, catalog) => ({ [`report/${name}.Report/definition.pbir`]: { datasetReference: { byConnection: { connectionString: `Data Source="powerbi://x/Shared";initial catalog=${catalog};access mode=readonly` } } } });
  put(root, { ...thin('Plain', 'sales'), ...thin('Quoted', '"Sales"'), ...thin('Elsewhere', 'Costs') });
  const by = Object.fromEntries(listReports(root, 'Sales').map((r) => [r.name, r]));
  assert.deepEqual(by.Plain, { name: 'Plain', path: 'report/Plain.Report', model: null, copy: 'model/Sales.SemanticModel' });
  assert.equal(by.Quoted.copy, 'model/Sales.SemanticModel');
  assert.equal(by.Elsewhere.copy, undefined);
  put(root, { 'old/Sales.SemanticModel/definition/tables/Sales.tmdl': MODEL });
  assert.equal(listReports(root, 'Sales').find((r) => r.name === 'Plain').copy, undefined); // two copies: we cannot tell which
});

test('a project without reports, and a broken definition.pbir, do not throw', () => {
  const root = ws();
  assert.deepEqual(listReports(root, 'Sales'), []);
  put(root, { 'report/Bad.Report/definition.pbir': '{ not json' });
  assert.deepEqual(listReports(root, 'Sales'), [{ name: 'Bad', path: 'report/Bad.Report', model: null }]);
});

test('uses: pages and measures in every report, directly or through another measure', () => {
  const root = twoReports();
  assert.deepEqual(usesOf(root, 'Sales', 'Sales[Margin]'), {
    reports: [{ report: 'Finance', pages: ['Overview'] }, { report: 'Overview', pages: ['Overview'] }],
    measures: ['Sales[Margin %]'],
  });
  assert.deepEqual(usesOf(root, 'Sales', '[margin %]'), { reports: [{ report: 'Finance', pages: ['Overview'] }], measures: [] });
  assert.deepEqual(usesOf(root, 'Sales', "'Sales'[Amount]").reports.map((r) => r.pages), [['Overview'], ['Detail', 'Overview']]);
  assert.deepEqual(usesOf(root, 'Sales', 'Note'), { reports: [], measures: [] });
  assert.throws(() => usesOf(root, 'Sales', 'Sales[Nope]'), /no such measure or column/);
  assert.throws(() => usesOf(root, 'Sales', 'Sales[Margin'), /Table\[Measure\]/);
});

test('uses: report filters reach every page, report measures count, the older report.json is read', () => {
  const root = twoReports();
  put(root, {
    'report/Finance.Report/definition/report.json': { filterConfig: { filters: [field('Sales', 'Amount')] } },
    'report/Overview.Report/definition/reportExtensions.json': { entities: [{ name: 'Sales', measures: [{ name: 'Local', expression: '[Note]' }] }] },
    ...page('report/Overview.Report', 'p3', 'Own', field('Sales', 'Local')),
    'report/Legacy.Report/definition.pbir': pbir('../../model/Sales.SemanticModel'),
    'report/Legacy.Report/report.json': { sections: [
      { name: 's1', displayName: 'Old page', visualContainers: [{ config: JSON.stringify(field('Sales', 'Note')) }] },
      { name: 's2', displayName: 'Other', visualContainers: [] }] },
    ...page('report/Finance.Report', 'p9', 'Blank'),
  });
  assert.deepEqual(usesOf(root, 'Sales', 'Sales[Amount]').reports.find((r) => r.report === 'Finance').pages, ['Blank', 'Overview']);
  assert.deepEqual(usesOf(root, 'Sales', '[Note]').reports, [{ report: 'Legacy', pages: ['Old page'] }, { report: 'Overview', pages: ['Own'] }]);
});

test('naming the report keeps the approval, version and date, and the records stay valid', () => {
  const root = twoReports();
  const { id } = addReq(root, { title: 'Margin card', original: 'add a margin card', acceptance: 'x', approved: true, evidence: 'user said yes' });
  const dir = reqDir(root, 'Sales');
  const file = join(dir, `${id}.md`);
  const before = listReqs(dir)[0].meta;
  assert.deepEqual(reportsOf(listReqs(dir)[0], listReports(root, 'Sales')), []);
  // An old date, so a reset to today would show.
  writeFileSync(file, readFileSync(file, 'utf8').replace(`updated: ${before.updated}`, 'updated: 2020-01-02'));
  setReport(root, { id, report: 'overview' });
  const after = listReqs(dir)[0].meta;
  assert.equal(after.report, 'Overview');
  assert.equal(after.updated, '2020-01-02');
  assert.equal(after.version, before.version);
  assert.equal(after.change_state, 'approved');
  assert.deepEqual(validate(root).errors, []);
  assert.equal(readAudit(dir).at(-1).field, 'report');
  assert.throws(() => setReport(root, { id, report: 'Nope' }), /no such report: Nope \(reports in Sales: Finance, Overview\)/);
  setReport(root, { id, report: 'Finance, Overview' });
  assert.deepEqual(reportsOf(listReqs(dir)[0], listReports(root, 'Sales')), ['Finance', 'Overview']);
  setReport(root, { id, report: 'none' });
  assert.equal(listReqs(dir)[0].meta.report, '');
});

test('one report needs no label; add, log and pbi req report take a name', async () => {
  const root = ws();
  put(root, { 'report/Only.Report/definition.pbir': pbir(null) });
  assert.deepEqual(reportsOf({ meta: {} }, listReports(root, 'Sales')), ['Only']);
  assert.equal((await cli(['req', 'add', '--title', 'T', '--report', 'only', '--', 'words'], root)).code, 0);
  logReq(root, { title: 'Fixed the title', report: 'Only' });
  assert.deepEqual(listReqs(reqDir(root, 'Sales')).map((r) => r.meta.report), ['Only', 'Only']);
  assert.throws(() => addReq(root, { title: 'T', original: 'x', report: 'Nope' }), /no such report/);
  assert.equal(listReqs(reqDir(root, 'Sales')).length, 2);
  const r = await cli(['req', 'report', 'REQ-001', 'none'], root);
  assert.equal(r.out, 'REQ-001: report none\n');
});
