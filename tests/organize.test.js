import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync, rmSync, renameSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planOrganize, applyOrganize, undoOrganize } from '../cli/lib/organize.js';
import { main } from '../cli/pbi.js';

const copyFixture = () => {
  const root = mkdtempSync(join(tmpdir(), 'organize-'));
  cpSync(new URL('./fixtures/hub-like/', import.meta.url), root, { recursive: true });
  return root;
};

test('plan uses source project names and produces cross-platform relative paths', () => {
  const p = planOrganize(copyFixture());
  assert.deepEqual(p.moves.map((m) => [m.from, m.to]), [
    ['Projects', 'projects'], ['projects/Alpha/MasterDataset', 'projects/Alpha/model'],
    ['projects/Alpha/Report', 'projects/Alpha/report'], ['projects/Alpha/Requirements', 'projects/Alpha/requirements'],
    ['kb/db/schema', 'kb/schema/db'], ['kb/db', 'kb/library/db'], ['kb/standards', 'kb/library/standards'],
    ['kb/00-index.md', 'kb/library/00-index.md'],
  ]);
});

test('apply writes journal before moving; undo restores original fixture bytes', () => {
  const root = copyFixture();
  const original = readFileSync(join(root, 'Projects/Alpha/CLAUDE.md'));
  const plan = planOrganize(root);
  const journal = applyOrganize(root, plan);
  assert.equal(readFileSync(join(root, 'projects/Alpha/CLAUDE.md'), 'utf8').includes('`model/A.pbip`'), true);
  undoOrganize(root, journal);
  assert.deepEqual(readFileSync(join(root, 'Projects/Alpha/CLAUDE.md')), original);
});

test('apply moves all fixture paths and rewrites the expected links', () => {
  const root = copyFixture();
  applyOrganize(root, planOrganize(root));
  for (const path of ['projects/Alpha/model/A.SemanticModel', 'projects/Alpha/model/A.pbip',
    'projects/Alpha/report/B.pbip', 'projects/Alpha/requirements/requirements.md',
    'kb/schema/db/Tables/dbo.T.sql', 'kb/library/db/queries/q.sql',
    'kb/library/standards/rules.md', 'kb/library/00-index.md']) assert.ok(existsSync(join(root, path)), path);
  assert.deepEqual(readdirSync(root).filter((name) => ['Projects', 'projects'].includes(name)), ['projects']);
  assert.deepEqual(readdirSync(join(root, 'kb')).filter((name) => ['db', 'standards'].includes(name)), []);
  assert.match(readFileSync(join(root, 'CLAUDE.md'), 'utf8'), /kb\\library\\standards\\rules\.md/);
  assert.match(readFileSync(join(root, 'CLAUDE.md'), 'utf8'), /kb\/schema\/db\/Tables\/dbo\.T\.sql/);
  assert.match(readFileSync(join(root, 'CLAUDE.md'), 'utf8'), /projects\\Alpha\\model\\A\.SemanticModel/);
  assert.match(readFileSync(join(root, 'CLAUDE.md'), 'utf8'), /kb\/library\/db\/queries\/q\.sql/);
  assert.match(readFileSync(join(root, 'projects/Alpha/CLAUDE.md'), 'utf8'), /model\/A\.pbip/);
  assert.match(readFileSync(join(root, 'projects/Alpha/CLAUDE.md'), 'utf8'), /report\\B\.pbip/);
  assert.match(readFileSync(join(root, 'projects/Alpha/STATUS.md'), 'utf8'), /requirements\\/);
});

test('prose and absolute path mentions stay unchanged', () => {
  const root = copyFixture();
  const prose = join(root, 'notes.md');
  const body = '## Projects\nthe Projects folder\nD:\\ws\\kb\\standards\\x.md\n';
  writeFileSync(prose, body);
  const plan = planOrganize(root);
  assert.ok(plan.warnings.some((warning) => warning.path === 'notes.md'));
  applyOrganize(root, plan);
  assert.equal(readFileSync(prose, 'utf8'), body);
});

test('scripts: paths of two or more folders follow the move, the rest is reported with its line', () => {
  const root = copyFixture(), at = (p) => join(root, p);
  writeFileSync(at('check.py'), [
    'A = "kb/standards/rules.md"', 'B = "kb\\\\db\\\\queries"', 'C = r"Projects\\Alpha\\MasterDataset\\A.pbip"',
    'D = ROOT / "MasterDataset" / "A.pbip"', 'E = "https://x.test/report/1"', 'F = "D:/other/kb/standards/x.md"', 'share = Report/total', '',
  ].join('\r\n'));
  const ansi = Buffer.concat([Buffer.from('-- caf'), Buffer.from([0xe9]), Buffer.from(' kb/standards/rules.md\n')]);
  writeFileSync(at('old.sql'), ansi);
  const plan = planOrganize(root);
  assert.deepEqual(plan.manual, ['check.py (line 4, 6)', 'old.sql (not UTF-8)']);
  const journal = applyOrganize(root, plan);
  assert.equal(readFileSync(at('check.py'), 'utf8'), [
    'A = "kb/library/standards/rules.md"', 'B = "kb\\\\library\\\\db\\\\queries"', 'C = r"projects\\Alpha\\model\\A.pbip"',
    'D = ROOT / "MasterDataset" / "A.pbip"', 'E = "https://x.test/report/1"', 'F = "D:/other/kb/standards/x.md"', 'share = Report/total', '',
  ].join('\r\n'));
  assert.deepEqual(readFileSync(at('old.sql')), ansi);
  undoOrganize(root, journal);
  assert.match(readFileSync(at('check.py'), 'utf8'), /A = "kb\/standards/);
});

test('.gitignore rules follow the moved folders: what git ignored stays ignored', () => {
  const root = copyFixture(), at = (p) => join(root, p);
  const git = (...a) => execFileSync('git', ['-C', root, '-c', 'core.ignorecase=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const ignored = (p) => { try { git('check-ignore', '-q', '--no-index', p); return true; } catch { return false; } };
  git('init', '-q');
  const before = ['# kb/db/ holds dumps', 'kb/db/', '/Projects/Alpha/MasterDataset/cache/', 'kb/standards/*.txt', '!kb/standards/keep.txt', 'MasterDataset/', '*.pbix', ''].join('\r\n');
  writeFileSync(at('.gitignore'), before);
  assert.ok(ignored('kb/db/schema/x.sql') && ignored('kb/db/queries/q.sql') && ignored('kb/standards/a.txt') && !ignored('kb/standards/keep.txt'));
  const plan = planOrganize(root);
  assert.ok(plan.rewrites.some((r) => r.path === '.gitignore'));
  assert.ok(plan.manual.includes('.gitignore (line 6)'), 'a bare name matches at any depth: a person decides');
  const journal = applyOrganize(root, plan);
  for (const p of ['kb/schema/db/x.sql', 'kb/library/db/queries/q.sql', 'projects/Alpha/model/cache/x', 'kb/library/standards/a.txt', 'a.pbix']) assert.ok(ignored(p), p);
  for (const p of ['kb/library/standards/keep.txt', 'kb/library/standards/rules.md', 'projects/Alpha/model/A.pbip']) assert.ok(!ignored(p), p);
  undoOrganize(root, journal);
  assert.equal(readFileSync(at('.gitignore'), 'utf8'), before);
});

test('undo restores BOM and CRLF bytes', () => {
  const root = copyFixture(), path = join(root, 'Projects/Alpha/STATUS.md');
  const bytes = Buffer.from('\uFEFF## Status\r\nProjects/Alpha/Requirements/\r\n');
  writeFileSync(path, bytes);
  const journal = applyOrganize(root, planOrganize(root));
  undoOrganize(root, journal);
  assert.deepEqual(readFileSync(path), bytes);
});

test('CLI previews, prompts, applies and undoes in a workspace copy', async () => {
  const root = copyFixture(), invoke = async (args, tty = false, answer = '') => {
    let out = '', err = '';
    await main(['organize', ...args], { cwd: root, isTTY: tty, prompt: async () => answer,
      out: (value) => { out += value; }, err: (value) => { err += value; } });
    return { out, err };
  };
  writeFileSync(join(root, 'pbi-workspace.json'), '{}\n');
  const before = readdirSync(root);
  const json = await invoke(['--json']);
  assert.match(json.out, /"moves"/);
  assert.deepEqual(readdirSync(root), before);
  const no = await invoke([], true, 'n');
  assert.match(no.out, /Moves \(8\)/);
  assert.match(no.err, /Close Power BI Desktop/);
  assert.ok(!readdirSync(root).includes('projects'));
  const yes = await invoke([], true, 'y');
  const journal = yes.out.match(/Journal: (.+)/)?.[1].trim();
  assert.ok(journal);
  await invoke(['--undo', journal]);
  assert.ok(existsSync(join(root, 'Projects')));
});

test('tracked fixture undo restores git status', (t) => {
  try { execFileSync('git', ['--version'], { stdio: 'ignore' }); } catch { t.skip('git is unavailable'); return; }
  const root = copyFixture();
  execFileSync('git', ['init', root], { stdio: 'ignore' });
  execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '.'], { stdio: 'ignore' });
  execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'fixture'], { stdio: 'ignore' });
  mkdirSync(join(root, '.git', 'info'), { recursive: true });
  writeFileSync(join(root, '.git', 'info', 'exclude'), '_archive/\n');
  const before = execFileSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8' });
  const journal = applyOrganize(root, planOrganize(root), { exec: (args) => execFileSync(args[0], args.slice(1), { encoding: 'utf8' }) });
  undoOrganize(root, journal, { exec: (args) => execFileSync(args[0], args.slice(1), { encoding: 'utf8' }) });
  assert.equal(execFileSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8' }), before);
});

test('a skipped projects rename keeps child moves under the original folder name', () => {
  const root = copyFixture();
  // Projects -> projects is planned first, so Dashboards -> projects is skipped and its children must stay under Dashboards.
  mkdirSync(join(root, 'Dashboards', 'Beta', 'Reports', 'C.Report'), { recursive: true });
  writeFileSync(join(root, 'Dashboards', 'Beta', 'Reports', 'C.Report', 'definition.pbir'), '{}\n');
  const both = planOrganize(root);
  const dash = both.skipped.find((s) => s.from === 'Dashboards');
  assert.ok(dash, 'Dashboards -> projects is skipped because Projects already moves there');
  assert.ok(both.moves.some((m) => m.from === 'Dashboards/Beta/Reports' && m.to === 'Dashboards/Beta/report'), JSON.stringify(both.moves));
  applyOrganize(root, both);
  assert.ok(existsSync(join(root, 'Dashboards', 'Beta', 'report', 'C.Report', 'definition.pbir')));
});

test('two project folders that map to one target: the second is skipped, not moved over the first', () => {
  const root = copyFixture();
  mkdirSync(join(root, 'Projects', 'Alpha', 'Reports'), { recursive: true });
  writeFileSync(join(root, 'Projects', 'Alpha', 'Reports', 'notes.md'), 'x\n');
  const plan = planOrganize(root);
  const reportMoves = plan.moves.filter((m) => m.to === 'projects/Alpha/report');
  assert.equal(reportMoves.length, 1);
  assert.ok(plan.skipped.some((s) => s.to === 'projects/Alpha/report' && /already moves there/.test(s.reason)));
  assert.doesNotThrow(() => applyOrganize(root, plan));
});

test('init hints at organize in a hub-like folder, not in a fresh one; doctor reports it', async () => {
  const run = async (cwd, args) => {
    let out = '';
    await main(args, { cwd, out: (v) => { out += v; }, err: () => {} });
    return out;
  };
  const fresh = mkdtempSync(join(tmpdir(), 'organize-fresh-'));
  assert.doesNotMatch(await run(fresh, ['init']), /pbi organize/);
  const hub = copyFixture();
  assert.match(await run(hub, ['init']), /\d+ items can be organized into the getpbiwright layout: run pbi organize/);
  const { doctor } = await import('../cli/lib/doctor.js');
  assert.equal(doctor({ root: hub }).find((c) => c.check === 'layout').status, 'warn');
  assert.equal(doctor({ root: fresh }).find((c) => c.check === 'layout').status, 'ok');
});

test('plan lists only files whose text really changes, with the same counts apply makes', () => {
  const root = copyFixture();
  const plan = planOrganize(root);
  assert.deepEqual(plan.rewrites, [
    { path: 'CLAUDE.md', count: 5 },
    { path: 'kb/library/00-index.md', count: 2 },
    { path: 'projects/Alpha/CLAUDE.md', count: 5 },
    { path: 'projects/Alpha/STATUS.md', count: 1 },
  ]);
  const untouched = readFileSync(join(root, 'kb', 'standards', 'rules.md'));
  applyOrganize(root, plan);
  assert.deepEqual(readFileSync(join(root, 'kb', 'library', 'standards', 'rules.md')), untouched);
});

test('an existing empty target folder is replaced, not a failure', () => {
  const root = copyFixture();
  mkdirSync(join(root, 'kb', 'library', 'standards'), { recursive: true });
  const plan = planOrganize(root);
  assert.ok(plan.moves.some((m) => m.to === 'kb/library/standards'));
  applyOrganize(root, plan);
  assert.ok(existsSync(join(root, 'kb', 'library', 'standards', 'rules.md')));
});

test('a report bound byPath across folders gets its definition.pbir updated, and undo restores it', () => {
  const root = copyFixture();
  // Report/B.Report bound to ../../MasterDataset/A.SemanticModel, as some real workspaces do.
  const pbir = join(root, 'Projects', 'Alpha', 'Report', 'B.Report', 'definition.pbir');
  const original = Buffer.from('{\r\n  "version": "4.0",\r\n  "datasetReference": { "byPath": { "path": "../../MasterDataset/A.SemanticModel" } }\r\n}\r\n');
  writeFileSync(pbir, original);
  const plan = planOrganize(root);
  assert.deepEqual(plan.bindings, [{
    path: 'projects/Alpha/report/B.Report/definition.pbir',
    from: '../../MasterDataset/A.SemanticModel',
    to: '../../model/A.SemanticModel',
  }]);
  const journal = applyOrganize(root, plan);
  const moved = join(root, 'projects', 'Alpha', 'report', 'B.Report', 'definition.pbir');
  assert.equal(readFileSync(moved, 'utf8'), original.toString('utf8').replace('MasterDataset', 'model'));
  assert.ok(existsSync(join(root, 'projects', 'Alpha', 'report', '..', '..', 'Alpha', 'model', 'A.SemanticModel')));
  undoOrganize(root, journal);
  assert.deepEqual(readFileSync(pbir), original);
});

test('files under _archive are never rewritten', () => {
  const root = copyFixture();
  mkdirSync(join(root, '_archive', 'old'), { recursive: true });
  writeFileSync(join(root, '_archive', 'old', 'notes.md'), 'See `kb/standards/rules.md`.\n');
  const plan = planOrganize(root);
  assert.ok(!plan.rewrites.some((r) => r.path.startsWith('_archive/')));
});

test('git mv refusing a folder with a deleted tracked file falls back to a plain rename; undo still restores', (t) => {
  try { execFileSync('git', ['--version'], { stdio: 'ignore' }); } catch { t.skip('git is unavailable'); return; }
  const root = copyFixture();
  const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { encoding: 'utf8' });
  git('init');
  git('add', '.');
  git('commit', '-m', 'fixture');
  writeFileSync(join(root, '.git', 'info', 'exclude'), '_archive/\n');
  rmSync(join(root, 'Projects', 'Alpha', 'Requirements', 'requirements.md')); // tracked, now missing: git mv Projects fails
  const before = git('status', '--porcelain');
  const exec = (args) => execFileSync(args[0], args.slice(1), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const journal = applyOrganize(root, planOrganize(root, { exec }), { exec });
  assert.deepEqual(readdirSync(root).filter((n) => /^projects$/i.test(n)), ['projects']);
  assert.equal(JSON.parse(readFileSync(journal, 'utf8')).moves[0].tracked, false);
  undoOrganize(root, journal, { exec });
  assert.equal(git('status', '--porcelain'), before);
});

test('a path behind a shell or batch variable ($KB/..., %KB%/...) is left alone', () => {
  const root = copyFixture();
  const doc = join(root, 'notes.md');
  writeFileSync(doc, 'run "$KB/standards/rules.md" and %KB%\\standards\\rules.md, then read kb/standards/rules.md\n');
  applyOrganize(root, planOrganize(root));
  assert.equal(readFileSync(doc, 'utf8'), 'run "$KB/standards/rules.md" and %KB%\\standards\\rules.md, then read kb/library/standards/rules.md\n');
});

test('undo removes the folders apply created once they are empty', () => {
  const root = copyFixture();
  const journal = applyOrganize(root, planOrganize(root));
  assert.ok(existsSync(join(root, 'kb', 'library')));
  undoOrganize(root, journal);
  assert.ok(!existsSync(join(root, 'kb', 'library')));
  assert.ok(!existsSync(join(root, 'kb', 'schema')));
});

test('links inside a file that moves are re-pointed from its new folder; external and missing links stay', () => {
  const root = copyFixture();
  const index = join(root, 'kb', '00-index.md');
  writeFileSync(index, readFileSync(index, 'utf8') + [
    '- [top](../CLAUDE.md)', '- [rules](standards/rules.md#top)', '- [ddl](./db/schema/Tables/dbo.T.sql)',
    '- [web](https://example.com/db/schema)', '- [gone](nope/x.md)', '', '[req]: ../Projects/Alpha/Requirements/requirements.md', '',
  ].join('\n'));
  const plan = planOrganize(root);
  applyOrganize(root, plan, { exec: () => { throw new Error('no git'); } });
  const text = readFileSync(join(root, 'kb', 'library', '00-index.md'), 'utf8');
  for (const line of ['- [top](../../CLAUDE.md)', '- [rules](standards/rules.md#top)', '- [ddl](../schema/db/Tables/dbo.T.sql)',
    '- [web](https://example.com/db/schema)', '- [gone](nope/x.md)', '[req]: ../../projects/Alpha/requirements/requirements.md',
    '- Rules: `kb/library/standards/rules.md`']) assert.ok(text.includes(line), `missing: ${line}\n${text}`);
  // Every rewritten local link resolves.
  for (const [, t] of text.matchAll(/\]\(([^)#]+)[^)]*\)|\]: (\S+)/g)) if (t && !t.includes(':') && t !== 'nope/x.md')
    assert.ok(existsSync(join(root, 'kb', 'library', t)), `broken: ${t}`);
});

test('a top-level folder of any name holding .pbip projects is organized; a lone project folder moves into projects/ as one project', () => {
  const root = copyFixture();
  cpSync(join(root, 'Projects'), join(root, 'Work'), { recursive: true });
  rmSync(join(root, 'Projects'), { recursive: true, force: true });
  mkdirSync(join(root, 'Solo', 'Report'), { recursive: true });
  writeFileSync(join(root, 'Solo', 'Report', 'S.pbip'), '{}');
  const moves = planOrganize(root).moves.map((m) => [m.from, m.to]);
  assert.deepEqual(moves[0], ['Work', 'projects']);
  assert.ok(moves.some(([f, t]) => f === 'projects/Alpha/MasterDataset' && t === 'projects/Alpha/model'));
  assert.ok(moves.some(([f, to]) => f === 'Solo' && to === 'projects/Solo'));
  assert.ok(moves.some(([f, to]) => f === 'projects/Solo/Report' && to === 'projects/Solo/report'));
});

test('a move that fails stops apply with the journal path; undo reverses only the moves that ran', () => {
  const root = copyFixture();
  const snap = () => Object.fromEntries(readdirSync(root, { recursive: true }).map(String).sort()
    .filter((p) => !p.startsWith('_archive') && existsSync(join(root, p)) && !statSync(join(root, p)).isDirectory())
    .map((p) => [p.replaceAll('\\', '/'), readFileSync(join(root, p)).toString('base64')]));
  const before = snap();
  let calls = 0;
  const rename = (a, b) => { if (++calls === 3) throw Object.assign(new Error('locked'), { code: 'EPERM' }); renameSync(a, b); };
  let err;
  try { applyOrganize(root, planOrganize(root), { rename }); } catch (e) { err = e; }
  assert.match(err.message, /move 2 of \d+ failed .*EPERM.*1 move was made and no file text was changed.*pbi organize --undo _archive\/organize-\d+\.json/);
  const journal = JSON.parse(readFileSync(err.journal, 'utf8'));
  assert.deepEqual(journal.moves.map((m) => m.done).slice(0, 3), [true, false, undefined]);
  undoOrganize(root, err.journal);
  assert.deepEqual(snap(), before);
  assert.deepEqual(readdirSync(root).filter((n) => n.toLowerCase() === 'projects'), ['Projects']);
});

test('loose project folders at the root move into projects/, parts are renamed, report bindings follow; kb and theme stay', () => {
  const root = mkdtempSync(join(tmpdir(), 'organize-'));
  const w = (rel, text = '{}') => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), text); };
  w('kb/INDEX.md', '# kb\n'); w('theme/t.json');
  w('Originator Performance/MasterDataset/O.pbip');
  w('Originator Performance/MasterDataset/O.SemanticModel/definition.pbism');
  w('Originator Performance/Report/R.pbip');
  w('Originator Performance/Report/R.Report/definition.pbir', JSON.stringify({ datasetReference: { byPath: { path: '../../MasterDataset/O.SemanticModel' } } }));
  w('Originator Performance/Requirements/story.txt', 'x');
  w('Originator Performance/export.xlsx', 'x');
  w('Notes/readme.txt', 'x');
  const plan = planOrganize(root);
  assert.deepEqual(plan.moves.map((m) => [m.from, m.to]), [
    ['Originator Performance', 'projects/Originator Performance'],
    ['projects/Originator Performance/MasterDataset', 'projects/Originator Performance/model'],
    ['projects/Originator Performance/Report', 'projects/Originator Performance/report'],
    ['projects/Originator Performance/Requirements', 'projects/Originator Performance/requirements'],
  ]);
  const journal = applyOrganize(root, plan);
  const pbir = join(root, 'projects/Originator Performance/report/R.Report/definition.pbir');
  assert.equal(JSON.parse(readFileSync(pbir, 'utf8')).datasetReference.byPath.path, '../../model/O.SemanticModel');
  assert.ok(existsSync(join(root, 'projects/Originator Performance/export.xlsx')));
  assert.ok(existsSync(join(root, 'Notes/readme.txt')) && existsSync(join(root, 'theme/t.json')));
  undoOrganize(root, journal);
  assert.ok(existsSync(join(root, 'Originator Performance/MasterDataset/O.pbip')));
  assert.equal(JSON.parse(readFileSync(join(root, 'Originator Performance/Report/R.Report/definition.pbir'), 'utf8')).datasetReference.byPath.path, '../../MasterDataset/O.SemanticModel');
});
