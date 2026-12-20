import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildCatalog, runCatalog } from '../cli/lib/catalog.js';

test('catalog is deterministic, read only, and captures models, sources, reports and measures', () => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-'));
  try {
    cpSync('tests/fixtures/hub-like', root, { recursive: true });
    const model = join(root, 'Projects/Alpha/MasterDataset/A.SemanticModel');
    const before = readdirSync(join(model, 'definition/tables')).map((n) => readFileSync(join(model, 'definition/tables', n)));
    const [file] = buildCatalog(root);
    const first = readFileSync(file, 'utf8');
    assert.match(first, /sql: sql-server\.example\.net \/ SalesDb/);
    assert.match(first, /sharepoint: https:\/\/example\.sharepoint\.com\/sites\/Finance/);
    assert.match(first, /Calendar \(dax\)/);
    assert.match(first, /Total Sales.*Sum of order amount/);
    assert.match(first, /format: #,0/);
    assert.match(first, /Sales\.OrderDate -> Calendar\.Date/);
    assert.match(first, /A\.Report \(byPath\)/);
    assert.match(first, /B\.Report \(byConnection:/);
    assert.match(first, /Report Margin/);
    assert.doesNotMatch(first, /SELECT Amount/);
    buildCatalog(root);
    assert.equal(readFileSync(file, 'utf8'), first);
    assert.deepEqual(readdirSync(join(model, 'definition/tables')).map((n) => readFileSync(join(model, 'definition/tables', n))), before);
    const output = []; assert.equal(runCatalog(root, [], { cwd: root, out: (s) => output.push(s), err: () => {} }), 0);
    assert.equal(output.length, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('measure formats come from that measure block, not a later column', () => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-format-'));
  try {
    cpSync('tests/fixtures/hub-like', root, { recursive: true });
    const file = join(root, 'Projects/Alpha/MasterDataset/A.SemanticModel/definition/tables/Sales.tmdl');
    writeFileSync(file, "table Sales\n    measure 'Sales (YoY) %' = 1\n        formatString: 0.0%\n    measure NoFormat = 2\n    column Later = 3\n        formatString: #,0\n");
    const [catalog] = buildCatalog(root);
    const text = readFileSync(catalog, 'utf8');
    assert.match(text, /Sales\.Sales \(YoY\) %: 1 \(format: 0\.0%\)/);
    assert.match(text, /Sales\.NoFormat: 2\n/);
    assert.doesNotMatch(text, /Sales\.NoFormat: 2 \(format:/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('source refresh inserts missing known keys and preserves filled values and body', () => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-source-'));
  try {
    cpSync('tests/fixtures/hub-like', root, { recursive: true });
    buildCatalog(root);
    const source = join(root, 'kb/sources/sql-sql-server-example-net-salesdb.md');
    writeFileSync(source, '---\nkind: sql\nname: Custom SQL\nrefresh: weekly\n---\nKeep these notes.\n');
    buildCatalog(root);
    const text = readFileSync(source, 'utf8');
    assert.match(text, /^---\nid: sql-sql-server-example-net-salesdb\nkind: sql\nname: Custom SQL\nused_by: \nrefresh: weekly\nowner_role: \n---\nKeep these notes\.\n$/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('reports bind to the matching model and unmatched connections are listed as unbound', () => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-binding-'));
  try {
    cpSync('tests/fixtures/hub-like', root, { recursive: true });
    const models = join(root, 'Projects/Alpha/MasterDataset');
    cpSync(join(models, 'A.SemanticModel'), join(models, 'C.SemanticModel'), { recursive: true });
    const unmatched = join(models, 'Z.Report');
    mkdirSync(unmatched, { recursive: true });
    writeFileSync(join(unmatched, 'definition.pbir'), JSON.stringify({
      datasetReference: { byConnection: { connectionString: 'Data Source=powerbi;Initial Catalog=Zed' } },
    }));

    buildCatalog(root);
    const a = readFileSync(join(root, 'kb/catalog/A.SemanticModel.md'), 'utf8');
    const c = readFileSync(join(root, 'kb/catalog/C.SemanticModel.md'), 'utf8');
    const unbound = readFileSync(join(root, 'kb/catalog/_unbound-reports.md'), 'utf8');
    assert.match(a, /B\.Report \(byConnection:/);
    assert.doesNotMatch(c, /B\.Report \(byConnection:/);
    assert.match(unbound, /Z\.Report \(unbound byConnection\)/);
    assert.doesNotMatch(a, /Z\.Report/);
    assert.doesNotMatch(c, /Z\.Report/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('catalog lists sources from every table partition', () => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-partitions-'));
  try {
    cpSync('tests/fixtures/hub-like', root, { recursive: true });
    const model = join(root, 'Projects/Alpha/MasterDataset/A.SemanticModel');
    const table = join(model, 'definition/tables/Sales.tmdl');
    writeFileSync(table, [
      'table Sales',
      '\tpartition SalesSql = m',
      '\t\tmode: import',
      '\t\tsource = ```Sql.Database("sql.example.net", "SalesDb")```',
      '\tpartition SalesExcel = m',
      '\t\tmode: import',
      '\t\tsource = ```Excel.Workbook(File.Contents("sales.xlsx"))```',
      '',
    ].join('\n'));

    buildCatalog(root);
    const catalog = readFileSync(join(root, 'kb/catalog/A.SemanticModel.md'), 'utf8');
    assert.match(catalog, /- excel: excel/);
    assert.match(catalog, /- sql: sql\.example\.net \/ SalesDb/);
    assert.match(catalog, /- Sales \(sql, excel\)/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('invalid report definition is listed as unreadable without throwing', () => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-unreadable-'));
  try {
    cpSync('tests/fixtures/hub-like', root, { recursive: true });
    const report = join(root, 'Projects/Alpha/MasterDataset/Bad.Report');
    mkdirSync(report, { recursive: true });
    writeFileSync(join(report, 'definition.pbir'), '{ invalid json');

    assert.doesNotThrow(() => buildCatalog(root));
    const unbound = readFileSync(join(root, 'kb/catalog/_unbound-reports.md'), 'utf8');
    assert.match(unbound, /Bad\.Report \(unreadable definition\.pbir\)/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('catalog never writes credentials from M arguments or report connection strings', async () => {
  const { safeLabel } = await import('../cli/lib/catalog.js');
  assert.equal(safeLabel('sql.example;User ID=analyst;Password=secret123'), 'sql.example');
  assert.equal(safeLabel('Data Source=sql.example;Initial Catalog=Sales;User ID=a;Password=b'), 'Data Source=sql.example;Initial Catalog=Sales');
  assert.equal(safeLabel('https://analyst:secret123@sql.example/db'), 'https://sql.example/db');
  assert.equal(safeLabel('sql-server.example.net'), 'sql-server.example.net');
  const root = mkdtempSync(join(tmpdir(), 'catalog-secret-'));
  try {
    cpSync('tests/fixtures/hub-like', root, { recursive: true });
    const sales = join(root, 'Projects/Alpha/MasterDataset/A.SemanticModel/definition/tables/Sales.tmdl');
    writeFileSync(sales, readFileSync(sales, 'utf8').replace('"sql-server.example.net"', '"sql.example;User ID=analyst;Password=secret123"'));
    const pbir = join(root, 'Projects/Alpha/Report/B.Report/definition.pbir');
    writeFileSync(pbir, readFileSync(pbir, 'utf8').replace('Initial Catalog=A', 'Initial Catalog=A;Password=secret123'));
    buildCatalog(root);
    for (const dir of ['catalog', 'sources']) {
      for (const f of readdirSync(join(root, 'kb', dir))) {
        assert.doesNotMatch(readFileSync(join(root, 'kb', dir, f), 'utf8'), /secret123/, `${dir}/${f}`);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
