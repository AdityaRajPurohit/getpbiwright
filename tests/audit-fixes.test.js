import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, utimesSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ws, cli } from './req-helpers.js';
import { withFileLock } from '../cli/lib/fsutil.js';
import { SECRET_RE } from '../cli/lib/layout.js';
import { applyOrganize, planOrganize, undoOrganize } from '../cli/lib/organize.js';
import { addReq, hasSecret, listReqs, logReq, reqDir, setStatus } from '../cli/lib/req.js';
import { applyImport } from '../cli/lib/req-import.js';
import { boardData, recordSession } from '../cli/lib/board.js';
import { buildCatalog } from '../cli/lib/catalog.js';
import { staleCatalog } from '../cli/lib/doctor.js';
import { otherCopies } from '../cli/lib/claude-plugins.js';
import { toCsv } from '../cli/lib/table.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'pbi-fix-'));
const hub = () => { const d = tmp(); cpSync('tests/fixtures/hub-like', d, { recursive: true }); return d; };

test('undo keeps a file edited after organize, and restores the others', async () => {
  const root = hub();
  const plan = planOrganize(root), journal = applyOrganize(root, plan);
  const record = JSON.parse(readFileSync(journal, 'utf8'));
  const [edited, other] = record.rewrites;
  const mine = `${readFileSync(join(root, edited.path), 'utf8')}\nMY NOTES\n`;
  writeFileSync(join(root, edited.path), mine);
  assert.deepEqual(undoOrganize(root, journal), { kept: [edited.originalPath], copied: [] });
  assert.equal(readFileSync(join(root, edited.originalPath), 'utf8'), mine);
  assert.equal(readFileSync(join(root, other.originalPath)).toString('base64'), other.data);
});

test('undo of a journal from an older version saves the current text before restoring', () => {
  const root = hub();
  const journal = applyOrganize(root, planOrganize(root));
  const record = JSON.parse(readFileSync(journal, 'utf8'));
  for (const r of record.rewrites) delete r.written;
  writeFileSync(journal, JSON.stringify(record));
  const r = record.rewrites[0];
  writeFileSync(join(root, r.path), 'MY NOTES');
  const { copied } = undoOrganize(root, journal);
  assert.equal(readFileSync(join(root, copied.find((p) => p.endsWith(r.originalPath))), 'utf8'), 'MY NOTES');
  assert.equal(readFileSync(join(root, r.originalPath)).toString('base64'), r.data);
});

test('a failed text change after the moves names the undo command', () => {
  const root = hub(), plan = planOrganize(root), target = join(root, plan.rewrites[0].path);
  let last = 0;
  // The file disappears after the last move, as if another program took it.
  const rename = (a, b) => { renameSync(a, b); if (++last && existsSync(target)) renameSync(target, `${target}.gone`); };
  let err;
  try { applyOrganize(root, plan, { rename }); } catch (e) { err = e; }
  assert.match(err?.message ?? '', /folders were moved.*pbi organize --undo _archive\/organize-\d+\.json/);
  assert.ok(err.journal);
});

test('an old lock is taken only when its process is gone', () => {
  const lock = join(tmp(), 'x.lock'), old = () => { const t = new Date(Date.now() - 11000); utimesSync(lock, t, t); };
  const url = new URL('../cli/lib/fsutil.js', import.meta.url).href;
  withFileLock(lock, () => {
    old();
    // A child that waits briefly must not get in while this process holds the lock.
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import { withFileLock } from ${JSON.stringify(url)}; withFileLock(${JSON.stringify(lock)}, () => console.log('IN'));`], { encoding: 'utf8', timeout: 1500 });
    assert.doesNotMatch(r.stdout, /IN/);
  });
  const dead = spawnSync(process.execPath, ['-e', '']).pid;
  writeFileSync(lock, String(dead)); old();
  assert.equal(withFileLock(lock, () => 'taken'), 'taken');
  assert.ok(!existsSync(lock));
});

test('facts and requirements refuse the same secrets, and surrogate key columns pass', () => {
  for (const s of ['Authorization: Bearer abcdefghijklmnop1234567890', 'https://bob:hunter22@host/x', 'https://a.example/x?sv=1&sig=abcdefghijklmnopqrstuv',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9', 'xoxr-1234567890-abcdefghijkl', 'access_token=abcdef']) {
    assert.ok(hasSecret(s), s); assert.ok(SECRET_RE.test(s), s);
  }
  for (const s of ['Join on SK_CustomerBillingAddressKey', 'SAS: monthly file', 'Token: shown on the card']) assert.ok(!hasSecret(s), s);
});

test('import adds every row, rebuilds the views once and keeps the audit chain', () => {
  const d = ws(), dir = reqDir(d, 'Sales');
  mkdirSync(join(dir, 'inbox'), { recursive: true });
  const words = ['north', 'cash', 'plant', 'visit', 'grade', 'route'];
  writeFileSync(join(dir, 'inbox', 'a.csv'), `ID,Title,Description\n${words.map((w, i) => `T-${i},${w} ${w}s,${w} only ${w}ing`).join('\n')}\n`);
  applyImport(d, { project: 'Sales' });
  assert.equal(listReqs(dir).length, words.length);
  assert.match(readFileSync(join(dir, 'INDEX.md'), 'utf8'), /6 requirements/);
});

test('a ledger row counts only what its own session finished', () => {
  const d = ws(), home = tmp();
  const a = addReq(d, { title: 'One', original: 'One' });
  setStatus(d, { id: a.id, status: 'Completed', session: 'A' });
  logReq(d, { title: 'Wider filter', objects: 'slicer Region', session: 'A' });
  for (const key of ['A', 'B']) recordSession(d, { key, started: '2026-12-30 10:00', done: '9' }, { home });
  const by = Object.fromEntries(boardData(d).sessions.map((s) => [s.key, [s.done, s.client_visible]]));
  assert.deepEqual(by, { A: ['1', '1'], B: ['0', '0'] });
});

test('catalog: twin model names get a file each, tab-indented formats stay with their measure, a broken extension file is listed', () => {
  const d = ws(['A', 'B']);
  for (const p of ['A', 'B']) {
    const t = join(d, 'projects', p, 'model', 'Sales.SemanticModel', 'definition', 'tables');
    mkdirSync(t, { recursive: true });
    writeFileSync(join(t, 'T.tmdl'), `table Only${p}\n\n\tmeasure First = 1\n\t\tlineageTag: a\n\n\tmeasure Second = 2\n\t\tformatString: 0.0%\n`);
  }
  const rep = join(d, 'projects', 'A', 'report', 'S.Report');
  mkdirSync(rep, { recursive: true });
  writeFileSync(join(rep, 'definition.pbir'), JSON.stringify({ datasetReference: { byPath: { path: '../../model/Sales.SemanticModel' } } }));
  writeFileSync(join(rep, 'reportExtensions.json'), '<<<<<<< HEAD');
  const [a, b] = buildCatalog(d).map((f) => readFileSync(f, 'utf8'));
  assert.match(a, /OnlyA/); assert.match(b, /OnlyB/);
  assert.match(a, /OnlyA\.First: 1\n- OnlyA\.Second: 2 \(format: 0\.0%\)/);
  assert.match(a, /unreadable reportExtensions\.json/);
  assert.deepEqual(staleCatalog(d), []);
});

test('csv guards a leading minus but leaves list items; odd plugin keys never reach the shell', () => {
  assert.equal(toCsv([['-2+3', '- item']]), "'-2+3,- item\r\n");
  const home = tmp(), dir = join(home, '.claude', 'plugins');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'installed_plugins.json'), JSON.stringify({ plugins: { 'powerbi-authoring@x & calc': [{ scope: 'user' }], 'powerbi-authoring@fabric': [{ scope: 'user' }] } }));
  assert.deepEqual(otherCopies(home, null), [{ key: 'powerbi-authoring@fabric', scope: 'user' }]);
});

test('organize --undo lists the kept files', async () => {
  const d = hub();
  await cli(['init'], d);
  const journal = applyOrganize(d, planOrganize(d));
  const [r] = JSON.parse(readFileSync(journal, 'utf8')).rewrites;
  writeFileSync(join(d, r.path), 'mine');
  const out = await cli(['organize', '--undo', journal], d);
  assert.ok(out.out.includes(`Kept, because you changed them after organize`) && out.out.includes(r.originalPath), out.out);
});
