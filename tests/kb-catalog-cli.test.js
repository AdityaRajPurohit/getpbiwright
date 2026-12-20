import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../cli/pbi.js';
import { initWorkspace } from '../cli/lib/workspace.js';

const capture = (cwd) => {
  const out = [];
  const err = [];
  return { ctx: { cwd, out: (s) => out.push(s), err: (s) => err.push(s) }, out, err };
};

test('pbi kb catalog writes the catalog, refreshes INDEX.md, and kb find sees it', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pbi-kb-catalog-'));
  try {
    initWorkspace(root, { name: 'Test' });
    cpSync(new URL('./fixtures/hub-like/Projects/', import.meta.url), join(root, 'Projects'), { recursive: true });

    const run = capture(root);
    assert.equal(await main(['kb', 'catalog'], run.ctx), 0, run.err.join(''));
    assert.ok(existsSync(join(root, 'kb', 'catalog', 'A.SemanticModel.md')));
    assert.match(readFileSync(join(root, 'kb', 'INDEX.md'), 'utf8'), /catalog\/A\.SemanticModel\.md/);

    const find = capture(root);
    assert.equal(await main(['kb', 'find', 'Orders per Customer'], find.ctx), 0);
    assert.ok(find.out.some((l) => l.startsWith('catalog/A.SemanticModel.md: ')), find.out.join(''));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
