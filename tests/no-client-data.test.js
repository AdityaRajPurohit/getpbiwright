import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

test('no client data in tracked files', (t) => {
  const list = process.env.GETPBIWRIGHT_DENYLIST;
  if (!list) return t.skip('GETPBIWRIGHT_DENYLIST not set');
  const terms = readFileSync(list, 'utf8').split(/\r?\n/).map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#')).map((l) => l.toLowerCase());
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  const hits = [];
  for (const f of files) {
    const buf = readFileSync(join(root, f));
    if (buf.includes(0)) continue;
    const text = buf.toString('utf8').toLowerCase();
    // Match a term only when not inside a longer word, so short terms do not hit words that merely contain them.
    for (const term of terms) {
      const re = new RegExp(`(?<![a-z])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`);
      if (re.test(text)) hits.push(`${f}: ${term}`);
    }
  }
  assert.deepEqual(hits, [], 'client terms found in tracked files');
});
