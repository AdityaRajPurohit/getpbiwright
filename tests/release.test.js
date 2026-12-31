import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ws } from './req-helpers.js';
import { readPublish, savePublish } from '../cli/lib/release.js';

const guid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const stage = (name, n, more = {}) => ({ name, workspace: `Sales ${name}`, workspaceId: guid(n), ...more });
const file = (root) => join(root, 'projects', 'Sales', 'publish.json');

test('stages are optional: none, one or several, in the order given', () => {
  const root = ws();
  assert.deepEqual(readPublish(root, 'Sales'), { stages: [], error: '' });
  assert.equal(existsSync(file(root)), false);
  savePublish(root, 'Sales', { stages: [{ name: 'Live', workspace: 'Sales' }] });
  assert.deepEqual(readPublish(root, 'Sales').stages, [{ name: 'Live', workspace: 'Sales', workspaceId: '', settings: {} }]);
  savePublish(root, 'Sales', { stages: [stage('Dev', 1, { settings: { Server: 'dev-sql' } }), stage('Test', 2), stage('Prod', 3)] });
  const { stages, error } = readPublish(root, 'Sales');
  assert.equal(error, '');
  assert.deepEqual(stages.map((s) => s.name), ['Dev', 'Test', 'Prod']);
  assert.deepEqual(stages[0].settings, { Server: 'dev-sql' });
});

test('stages that could send a report to the wrong place, or hold a credential, are refused', () => {
  const root = ws();
  const save = (...stages) => () => savePublish(root, 'Sales', { stages });
  assert.throws(save(stage('Dev', 1), stage('dev', 2)), /two stages are called dev/);
  assert.throws(save(stage('Dev', 1), stage('Prod', 1)), /same workspace/);
  assert.throws(save({ name: 'Dev', workspace: 'Sales' }, { name: 'Prod', workspace: 'sales', workspaceId: guid(1) }), /same workspace/);
  assert.throws(save(stage('Dev', 1, { workspaceId: 'my-workspace' })), /not a workspace ID/);
  assert.throws(save({ workspace: 'Sales' }), /no name/);
  assert.throws(save({ name: 'Dev' }), /no workspace/);
  assert.throws(save(stage('Dev', 1, { settings: { Password: 'hunter22' } })), /credential/);
  assert.throws(save(stage('Dev', 1, { settings: { Rows: 5 } })), /must be text/);
  assert.equal(existsSync(file(root)), false);
  // Two workspaces may share a name when their IDs show they differ.
  save(stage('Dev', 1, { workspace: 'Sales' }), stage('Prod', 2, { workspace: 'Sales' }))();
});

test('a publish.json that cannot be read is reported and never overwritten', () => {
  const root = ws();
  for (const bad of ['{ "stages": [', '', '[]', '{}', '{"stages":[{"name":"Dev"}]}']) {
    writeFileSync(file(root), bad);
    const { stages, error } = readPublish(root, 'Sales');
    assert.deepEqual(stages, []);
    assert.match(error, /^publish\.json of Sales: /);
    assert.throws(() => savePublish(root, 'Sales', { stages: [stage('Dev', 1)] }), /left as it is/);
    assert.equal(readFileSync(file(root), 'utf8'), bad);
  }
});

test('keys from a newer version survive a save', () => {
  const root = ws();
  writeFileSync(file(root), JSON.stringify({ future: 1, stages: [stage('Dev', 1, { items: { a: 'b' } })] }));
  savePublish(root, 'Sales', { stages: readPublish(root, 'Sales').stages });
  const saved = JSON.parse(readFileSync(file(root), 'utf8'));
  assert.equal(saved.future, 1);
  assert.deepEqual(saved.stages[0].items, { a: 'b' });
});
