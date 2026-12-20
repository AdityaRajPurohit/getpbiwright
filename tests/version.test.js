import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const j = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));

test('package, plugin and gemini extension share one version', () => {
  const v = j('package.json').version;
  assert.match(v, /^\d+\.\d+\.\d+$/);
  assert.equal(j('.claude-plugin/plugin.json').version, v);
  assert.equal(j('gemini-extension.json').version, v);
});
