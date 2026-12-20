import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FACT_TYPES, KB_AREAS, SOURCE_KINDS, M_SOURCE_FUNCTIONS, PROJECT_DIRS, PROJECT_DIR_ALIASES,
  isSkippedDir, isTextFile, isBinary, SECRET_RE, assertNoSecret,
} from '../cli/lib/layout.js';

test('layout: fact types keep the v1 six and add three', () => {
  for (const t of ['column-meaning', 'use-this-source', 'measure', 'gotcha', 'rule', 'decision', 'definition', 'environment', 'open-question'])
    assert.ok(FACT_TYPES.includes(t), t);
  assert.equal(FACT_TYPES.length, 9);
  assert.deepEqual(KB_AREAS, ['facts', 'sources', 'schema', 'catalog', 'library']);
});

test('layout: every mapped kind is a known source kind, every alias target a project dir', () => {
  for (const [, kind] of M_SOURCE_FUNCTIONS) assert.ok(SOURCE_KINDS.includes(kind), kind);
  for (const k of Object.keys(PROJECT_DIR_ALIASES)) assert.ok(PROJECT_DIRS.includes(k), k);
});

test('layout: skip rules', () => {
  assert.ok(isSkippedDir('.git'));
  assert.ok(isSkippedDir('node_modules'));
  assert.ok(!isSkippedDir('A.SemanticModel'));
  assert.ok(isSkippedDir('A.SemanticModel', { forOrganize: true }));
  assert.ok(isSkippedDir('B.Report', { forOrganize: true }));
  assert.ok(!isSkippedDir('Reports', { forOrganize: true }));
});

test('layout: text and binary detection', () => {
  assert.ok(isTextFile('a/b/dbo.T.sql'));
  assert.ok(isTextFile('X.TMDL'));
  assert.ok(!isTextFile('book.xlsx'));
  assert.ok(isBinary(Buffer.from([65, 0, 66])));
  assert.ok(!isBinary(Buffer.from('plain')));
});

test('layout: secret guard blocks values, not mentions', () => {
  for (const bad of [
    'password=hunter22', 'Server=x;User ID=u;Password=abc123;', 'api_key: sk_live_aaaaaaaaaaaaaaaa',
    'Authorization: Bearer abcdefghijklmnopqrstuvwxyz', 'AccountKey=abcd1234', '-----BEGIN RSA PRIVATE KEY-----',
    'token = ghp_aaaaaaaaaaaaaaaaaaaaaaaa', 'https://x.blob.core.windows.net/c?sv=1&sig=abcdefghijklmnop1234',
  ]) assert.ok(SECRET_RE.test(bad), bad);
  for (const ok of [
    'Never store the password in the model.', 'The refresh token expires after 90 days.',
    'Server=sql.example.net;Database=SalesDb', 'Use the service principal from the vault.',
  ]) assert.ok(!SECRET_RE.test(ok), ok);
  assert.throws(() => assertNoSecret('pwd: letmein', 'body'), /body looks like it holds a secret/);
  assert.doesNotThrow(() => assertNoSecret('no credentials here'));
});

test('layout: secret guard catches user:password in a URL', () => {
  assert.ok(SECRET_RE.test('https://analyst:secret123@sql.example/db'));
  assert.ok(!SECRET_RE.test('https://example.sharepoint.com/sites/Finance'));
});
