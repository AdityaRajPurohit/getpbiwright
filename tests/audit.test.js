import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { parseTmdl, unquote } from '../cli/lib/tmdl.js';
import { auditProject, normalizeDax } from '../cli/lib/audit.js';
import { main } from '../cli/pbi.js';

const EXAMPLE = fileURLToPath(new URL('../examples/sample-pbip', import.meta.url));
const cli = async (argv, cwd = process.cwd()) => {
  let out = '', err = '';
  const code = await main(argv, { cwd, out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
};
const brief = (findings) => findings.map((f) => `${f.severity} ${f.rule} ${f.subject}`).sort();

test('unquote handles single quotes and doubled quotes', () => {
  assert.equal(unquote("'Total Sales'"), 'Total Sales');
  assert.equal(unquote("'Bob''s'"), "Bob's");
  assert.equal(unquote('Sales'), 'Sales');
});

test('parseTmdl reads tables, columns, measures (single, fenced, multi-line) with lines and docs', () => {
  const text = [
    'table Sales',
    '\tmeasure A = SUM(Sales[X])',
    '\t\tformatString: 0',
    '',
    '\t/// reason: kept on purpose',
    "\tmeasure 'B C' =",
    '\t\t\t\tVAR t = 1',
    '\t\t\t\tRETURN t / 2',
    '\t\tformatString: 0',
    '',
    '\tmeasure D = ```',
    '\t\t\tDIVIDE(1, 2)',
    '\t\t\t```',
    '\t\tformatString: 0',
    '',
    '\tcolumn X',
    '\t\tdataType: int64',
    '\tpartition Sales = m',
    '\t\tsource = 1 / 2',
  ].join('\n');
  const { tables } = parseTmdl(text, 'tables/Sales.tmdl');
  assert.equal(tables.length, 1);
  const t = tables[0];
  assert.equal(t.name, 'Sales');
  assert.equal(t.line, 1);
  assert.deepEqual(t.columns.map((c) => [c.name, c.line]), [['X', 16]]);
  assert.deepEqual(t.measures.map((m) => m.name), ['A', 'B C', 'D']);
  assert.equal(t.measures[0].expr, 'SUM(Sales[X])');
  assert.equal(t.measures[1].doc, 'reason: kept on purpose');
  assert.match(t.measures[1].expr, /RETURN t \/ 2/);
  assert.equal(t.measures[2].expr, 'DIVIDE(1, 2)');
  assert.equal(t.measures[2].line, 11);
  assert.ok(!t.measures.some((m) => /1 \/ 2/.test(m.expr)), 'partition source is not a measure');
});

test('parseTmdl reads relationships: defaults, bidirectional, many-to-many, doc', () => {
  const text = [
    '/// reason: shared slicer',
    'relationship r1',
    '\tcrossFilteringBehavior: bothDirections',
    '\tfromColumn: Sales.CustomerKey',
    "\ttoColumn: 'Dim Customer'.CustomerKey",
    '',
    'relationship r2',
    '\tfromCardinality: many',
    '\ttoCardinality: many',
    '\tfromColumn: A.K',
    '\ttoColumn: B.K',
  ].join('\n');
  const { relationships: [r1, r2] } = parseTmdl(text, 'relationships.tmdl');
  assert.deepEqual(r1.from, { table: 'Sales', column: 'CustomerKey' });
  assert.deepEqual(r1.to, { table: 'Dim Customer', column: 'CustomerKey' });
  assert.equal(r1.bidirectional, true);
  assert.equal(r1.manyToMany, false);
  assert.equal(r1.doc, 'reason: shared slicer');
  assert.equal(r1.line, 2);
  assert.equal(r2.manyToMany, true);
  assert.equal(r2.bidirectional, false);
});

test('parseTmdl accepts CRLF and 4-space indentation', () => {
  const { tables } = parseTmdl('table T\r\n    column C\r\n        dataType: string\r\n', 'T.tmdl');
  assert.deepEqual(tables[0].columns.map((c) => c.name), ['C']);
});

test('normalizeDax ignores case, whitespace and comments', () => {
  assert.equal(normalizeDax('SUM( Sales[Amount] ) // total'), normalizeDax('sum(sales[amount])'));
});

test('audit finds exactly the planted problems in examples/sample-pbip', () => {
  const { findings } = auditProject(EXAMPLE);
  assert.deepEqual(brief(findings), [
    'error auto-date-table LocalDateTable_8d1f2a',
    'error divide-unguarded Sales[Avg Price]',
    'error relationship-no-reason returns-customer',
    'warning dim-duplicates-fact-column Product',
    'warning unused-column Sales[LegacyFlag]',
    'warning unused-table Scratch',
  ]);
  for (const f of findings) assert.ok(f.file && f.line > 0, `${f.rule} has file:line`);
  const div = findings.find((f) => f.rule === 'divide-unguarded');
  assert.equal(div.file, 'Sample.SemanticModel/definition/tables/Sales.tmdl');
  assert.equal(div.line, 12);
});

test('reason annotation silences the relationship and divide errors', () => {
  const files = {
    'definition/tables/F.tmdl': 'table F\n\t/// reason: denominator checked upstream\n\tmeasure M = 1 / 2\n\tcolumn K\n',
    'definition/tables/D.tmdl': 'table D\n\tcolumn K\n\tcolumn Z\n',
    'definition/relationships.tmdl': '/// reason: slicer\nrelationship r\n\tcrossFilteringBehavior: bothDirections\n\tfromColumn: F.K\n\ttoColumn: D.K\n',
  };
  const { findings } = auditProject(null, { files });
  assert.deepEqual(brief(findings.filter((f) => f.severity === 'error')), []);
});

test('a reason in the description of either joined table silences relationship-no-reason', () => {
  const rel = 'relationship r\n\tcrossFilteringBehavior: bothDirections\n\tfromColumn: F.K\n\ttoColumn: D.K\n';
  const run = (fDoc, dDoc) => auditProject(null, { files: {
    'definition/tables/F.tmdl': `${fDoc}table F\n\tcolumn K\n`,
    'definition/tables/D.tmdl': `${dDoc}table D\n\tcolumn K\n\tcolumn Z\n`,
    'definition/relationships.tmdl': rel,
  } }).findings.filter((f) => f.rule === 'relationship-no-reason').length;
  assert.equal(run('', ''), 1, 'no reason anywhere is flagged');
  assert.equal(run('/// reason: bridge, must filter forward\n', ''), 0, 'from-table description');
  assert.equal(run('', '/// Calendar. reason: bridge, must filter forward\n'), 0, 'to-table description');
  assert.equal(run('/// Just a description\n', '/// No justification here\n'), 1, 'a description without "reason:" does not count');
});

test('divide-unguarded ignores a nonzero literal divisor but flags columns, measures, expressions and zero', () => {
  const measure = (name, expr) => `\tmeasure ${name} = ${expr}\n`;
  const files = {
    'definition/tables/F.tmdl': 'table F\n' + [
      ['Pct', 'SUM(F[A]) / 100'], ['Mil', 'SUM(F[A]) / 1000000'], ['Dec', 'SUM(F[A]) / 12.5'], ['Nested', 'SUMX(F, F[A] * RELATED(D[P]) / 100)'],
      ['Col', 'SUM(F[A]) / SUM(F[B])'], ['Meas', '[Pct] / [Mil]'], ['Paren', 'SUM(F[A]) / (1 + 1)'], ['Zero', 'SUM(F[A]) / 0'], ['Mixed', 'SUM(F[A]) / 100 / SUM(F[B])'],
    ].map(([n, e]) => measure(n, e)).join('') + '\tcolumn A\n\tcolumn B\n',
    'definition/tables/D.tmdl': 'table D\n\tcolumn P\n',
  };
  const flagged = auditProject(null, { files }).findings.filter((f) => f.rule === 'divide-unguarded').map((f) => f.subject).sort();
  assert.deepEqual(flagged, ['F[Col]', 'F[Meas]', 'F[Mixed]', 'F[Paren]', 'F[Zero]']);
});

test('strict promotes warnings to errors', () => {
  const { findings } = auditProject(EXAMPLE, { strict: true });
  assert.ok(findings.every((f) => f.severity === 'error'));
  assert.equal(findings.length, 6);
});

test('measure duplicating a KB measure is a warning', () => {
  const files = { 'definition/tables/F.tmdl': 'table F\n\tmeasure Rev = SUM(F[Amt])\n\tcolumn Amt\n' };
  const kbMeasures = [{ subject: 'Total Revenue', body: '`sum(F[Amt])`' }];
  const { findings } = auditProject(null, { files, kbMeasures });
  assert.deepEqual(brief(findings.filter((f) => f.rule === 'duplicate-kb-measure')), ['warning duplicate-kb-measure F[Rev]']);
});

test('pbi audit: exit 1 on errors, 0 when clean, 2 on a path with no TMDL', async () => {
  const r = await cli(['audit', EXAMPLE]);
  assert.equal(r.code, 1);
  assert.match(r.out, /Sample\.SemanticModel\/definition\/tables\/Sales\.tmdl:12: error divide-unguarded/);
  assert.match(r.out, /3 errors, 3 warnings/);
  const none = await cli(['audit', fileURLToPath(new URL('../cli', import.meta.url))]);
  assert.equal(none.code, 2);
  assert.match(none.err, /no \.tmdl files/);
});

test('pbi audit --json prints findings', async () => {
  const r = await cli(['audit', EXAMPLE, '--json']);
  const j = JSON.parse(r.out);
  assert.equal(j.findings.length, 6);
  assert.equal(r.code, 1);
});

test('review fixes: qualified refs, comments, missing endpoints, one-line fences', () => {
  const report = [JSON.stringify({ f: { Expression: { SourceRef: { Entity: 'Sales' } }, Property: 'Total' } })];
  const files = {
    'definition/tables/Sales.tmdl': [
      'table Sales',
      '\tmeasure Total = SUM(Orders[Status]) // Legacy[Flag]',
      '\tmeasure Fenced = ```DIVIDE(1, 2)```',
      '\tcolumn Status',
      '\tcolumn Flag',
    ].join('\n'),
    'definition/tables/Orders.tmdl': 'table Orders\n\tcolumn Status\n',
    'definition/tables/Legacy.tmdl': 'table Legacy\n\tmeasure M = 1 // mentions Sales\n\tcolumn Flag\n',
    'definition/relationships.tmdl': 'relationship broken\n\tfromColumn: Sales.Key\n',
  };
  const { findings } = auditProject(null, { files, reports: report });
  const got = brief(findings);
  assert.ok(got.includes('warning unused-column Sales[Status]'), 'Orders[Status] must not mark Sales[Status] used');
  assert.ok(got.includes('warning unused-column Sales[Flag]'), 'comment ref must not count');
  assert.ok(!got.some((g) => g.includes('divide-unguarded')), 'fenced DIVIDE on one line is parsed, not swallowed');
});

test('audit skips symlinks and matches extensions case-insensitively', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const d = mkdtempSync(join(tmpdir(), 'pbi-audit-'));
  mkdirSync(join(d, 'M.SemanticModel', 'definition'), { recursive: true });
  writeFileSync(join(d, 'M.SemanticModel', 'definition', 'T.TMDL'), 'table T\n\tcolumn C\n');
  try { symlinkSync(join(d, 'missing.tmdl'), join(d, 'broken.tmdl')); } catch { /* symlinks may need privileges */ }
  const { tmdlFiles } = auditProject(d);
  assert.equal(tmdlFiles, 1);
});

// ---------- what counts as "used" ----------
const REPORT = [JSON.stringify({ a: { Expression: { SourceRef: { Entity: 'Sales' } }, Property: 'Amt' } })];
const SALES = 'table Sales\n\tcolumn Amt\n\tcolumn Region\n';
const unused = (files, reports = REPORT) => auditProject('.', { files, reports }).findings.filter((f) => f.rule.startsWith('unused')).map((f) => f.subject);

test('a column used only by row-level security is not reported as unused', () => {
  const role = (body) => ({ 'm/Sales.tmdl': SALES, 'm/roles/R.tmdl': `role R\n\tmodelPermission: read\n${body}` });
  assert.deepEqual(unused(role('\ttablePermission Sales = Sales[Region] = "x"\n')), []);
  assert.deepEqual(unused(role('\ttablePermission Sales = [Region] = USERPRINCIPALNAME()\n')), []);
  assert.deepEqual(unused(role('\ttablePermission Sales =\n\t\t\tVAR u = USERNAME()\n\t\t\tRETURN [Region] = u\n')), []);
});

test('calculated tables, hierarchies, calculation items and functions count as uses; M partitions do not', () => {
  assert.deepEqual(unused({ 'm/Sales.tmdl': SALES, 'm/C.tmdl': 'table C\n\tcolumn Region\n\tpartition C = calculated\n\t\tmode: import\n\t\tsource = DISTINCT(Sales[Region])\n' }), ['C']);
  assert.deepEqual(unused({ 'm/Sales.tmdl': `${SALES}\thierarchy H\n\t\tlevel Region\n\t\t\tcolumn: Region\n` }), []);
  assert.deepEqual(unused({ 'm/Sales.tmdl': SALES, 'm/G.tmdl': 'table G\n\tcalculationGroup\n\t\tcalculationItem X = CALCULATE(SELECTEDMEASURE(), Sales[Region] = "a")\n' }), ['G']);
  assert.deepEqual(unused({ 'm/Sales.tmdl': SALES, 'm/functions.tmdl': 'function F = () => MAX(Sales[Region])\n' }), []);
  assert.deepEqual(unused({ 'm/Sales.tmdl': `${SALES}\tpartition p = m\n\t\tmode: import\n\t\tsource = Table.SelectRows(x, each [Region] <> null)\n` }), ['Sales[Region]']);
});

test('report filters by alias, report-level measures, stringified config and a BOM are all read', () => {
  const f = { 'm/Sales.tmdl': SALES };
  const alias = JSON.stringify({ filter: { From: [{ Name: 's', Entity: 'Sales' }], Where: [{ Column: { Expression: { SourceRef: { Source: 's' } }, Property: 'Region' } }] } });
  assert.deepEqual(unused(f, [...REPORT, alias]), []);
  assert.deepEqual(unused(f, [...REPORT, JSON.stringify({ entities: [{ measures: [{ name: 'M', expression: 'MAX(Sales[Region])' }] }] })]), []);
  assert.deepEqual(unused(f, [JSON.stringify({ config: JSON.stringify([JSON.parse(REPORT[0]), JSON.parse(alias)]) })]), []);
  assert.deepEqual(unused({ 'm/Sales.tmdl': 'table Sales\n\tcolumn Amt\n' }, [`\uFEFF${REPORT[0]}`]), []);
});

test('two models that share a table name are audited apart, each with its own report', () => {
  const files = {
    'A.SemanticModel/definition/Sales.tmdl': SALES,
    'B.SemanticModel/definition/Sales.tmdl': 'table Sales\n\tcolumn Id\n',
    'B.SemanticModel/definition/Geo.tmdl': 'table Geo\n\tcolumn Region\n',
    'B.SemanticModel/definition/rel.tmdl': 'relationship r\n\tfromColumn: Sales.Id\n\ttoColumn: Geo.Region\n',
  };
  assert.deepEqual(auditProject('.', { files }).findings, []);
  const pbir = (report, model) => ({ report, path: `${report}/definition.pbir`, text: JSON.stringify({ datasetReference: { byPath: { path: `../${model}` } } }) });
  const reports = [pbir('A.Report', 'A.SemanticModel'), { report: 'A.Report', path: 'A.Report/v.json', text: REPORT[0] }];
  const r = auditProject('.', { files, reports });
  assert.deepEqual(r.findings.map((f) => f.subject), ['Sales[Region]']);
  assert.equal(r.unusedChecked, false, 'model B has no report, so its unused checks did not run');
});

test('a slash inside a -- comment is not a division', () => {
  assert.deepEqual(auditProject('.', { files: { 'm/S.tmdl': 'table S\n\tmeasure M =\n\t\t\tSUM(S[A]) -- net a / b\n' } }).findings, []);
});
