import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildCatalog } from '../cli/lib/catalog.js';

// Shapes seen in real workspaces that the fenced fixture does not cover.
const UNFENCED = [
  'table Leads',
  '\tlineageTag: 2b000000-0000-0000-0000-000000000009',
  '',
  '\tcolumn Id',
  '\t\tdataType: string',
  '\t\tsourceColumn: Id',
  '',
  '\tpartition Leads = m',
  '\t\tmode: import',
  '\t\tsource =',
  '\t\t\t\tlet',
  '\t\t\t\t    Source = Salesforce.Data("https://login.example.com/", [ApiVersion=48]),',
  '\t\t\t\t    Lead = Source{[Name="Lead"]}[Data]',
  '\t\t\t\tin',
  '\t\t\t\t    Lead',
  '',
].join('\n');

const copy = () => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-shapes-'));
  cpSync('tests/fixtures/hub-like', root, { recursive: true });
  return root;
};

test('an unfenced partition source (indented block under source =) is cataloged', () => {
  const root = copy();
  try {
    const tables = join(root, 'Projects/Alpha/MasterDataset/A.SemanticModel/definition/tables');
    writeFileSync(join(tables, 'Leads.tmdl'), UNFENCED);
    const [file] = buildCatalog(root).filter((f) => f.endsWith('A.SemanticModel.md'));
    const text = readFileSync(file, 'utf8');
    assert.match(text, /- salesforce: https:\/\/login\.example\.com\//);
    assert.match(text, /- Leads \(salesforce\)/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a table that reads a shared expression inherits its sources, and every call in a query counts', () => {
  const root = copy();
  try {
    const def = join(root, 'Projects/Alpha/MasterDataset/A.SemanticModel/definition');
    writeFileSync(join(def, 'expressions.tmdl'), [
      'expression GoalsWorkbook =',
      '\t\tlet',
      '\t\t    Files = SharePoint.Files("https://example.sharepoint.com/sites/Goals", [ApiVersion = 15]),',
      '\t\t    Book = Files{0}[Content]',
      '\t\tin',
      '\t\t    Book',
      '',
    ].join('\n'));
    writeFileSync(join(def, 'tables', 'Goals.tmdl'), [
      'table Goals',
      '\tcolumn Goal',
      '\t\tdataType: decimal',
      '',
      '\tpartition Goals = m',
      '\t\tmode: import',
      '\t\tsource =',
      '\t\t\t\tlet',
      '\t\t\t\t    Src = Excel.Workbook(GoalsWorkbook, null, true),',
      '\t\t\t\t    Ref = Sql.Database("sql-server.example.net", "SalesDb")',
      '\t\t\t\tin',
      '\t\t\t\t    Src',
      '',
    ].join('\n'));
    const [file] = buildCatalog(root).filter((f) => f.endsWith('A.SemanticModel.md'));
    const text = readFileSync(file, 'utf8');
    assert.match(text, /- Goals \(excel, sql, sharepoint\)/);
    assert.match(text, /- sharepoint: https:\/\/example\.sharepoint\.com\/sites\/Goals/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('models under _archive are not cataloged', () => {
  const root = copy();
  try {
    const old = join(root, '_archive', 'old', 'Old.SemanticModel', 'definition', 'tables');
    mkdirSync(old, { recursive: true });
    writeFileSync(join(old, 'T.tmdl'), 'table T\n\tcolumn C\n\t\tdataType: string\n');
    buildCatalog(root);
    assert.ok(!existsSync(join(root, 'kb', 'catalog', 'Old.SemanticModel.md')));
    assert.ok(readdirSync(join(root, 'kb', 'catalog')).includes('A.SemanticModel.md'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
