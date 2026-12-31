import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ws, cli } from './req-helpers.js';
import { readPublish, savePublish, addRelease, checkRelease, listReleases, releaseNotes, stageState, recordBaseline } from '../cli/lib/release.js';
import { addReq, changeReq, approveReq, logReq, setStatus, readAudit, reqDir, validate, verifyAudit } from '../cli/lib/req.js';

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

// ---------- releases ----------

const THREE = [stage('Dev', 1), stage('Test', 2), stage('Prod', 3)];
const project = (stages = THREE) => {
  const root = ws();
  cpSync(new URL('./fixtures/two-reports/', import.meta.url), join(root, 'projects', 'Sales'), { recursive: true });
  if (stages) savePublish(root, 'Sales', { stages });
  return root;
};
const done = (root, title, report, status = 'Tested') => {
  const { id } = addReq(root, { title, original: title, report, set: { client_visible: 'yes' } });
  setStatus(root, { id, status });
  return id;
};
const add = (root, stageName, reports, more) => addRelease(root, { stage: stageName, reports, ...more });
const waiting = (root) => stageState(root, 'Sales').waiting;

test('a request waits for a stage until its report is published there; the request files and the audit log stay sound', () => {
  const root = project();
  const a = done(root, 'Margin card', 'Overview'), b = done(root, 'Cost page', 'Finance');
  const files = () => readdirSync(reqDir(root, 'Sales')).filter((f) => /^REQ-/.test(f)).map((f) => readFileSync(join(reqDir(root, 'Sales'), f), 'utf8'));
  const before = files(), events = readAudit(reqDir(root, 'Sales')).length;
  assert.deepEqual(waiting(root), { Dev: [a, b], Test: [a, b], Prod: [a, b] });
  assert.deepEqual(add(root, 'dev', ['overview']).reqs, [a]);
  assert.deepEqual(waiting(root), { Dev: [b], Test: [a, b], Prod: [a, b] });
  assert.deepEqual(files(), before);
  assert.equal(readAudit(reqDir(root, 'Sales')).length, events + 1);
  assert.deepEqual(verifyAudit(reqDir(root, 'Sales')), []);
  assert.deepEqual(validate(root).errors, []);
  const [rel] = listReleases(root, 'Sales');
  assert.deepEqual(rel.items.map((i) => i.split(' ')[0]), ['report/Overview.Report', 'model/Sales.SemanticModel']);
  assert.equal(rel.workspaceId, guid(1));
});

test('a pipeline copies only what the stage before it has', () => {
  const root = project();
  const a = done(root, 'Margin card', 'Overview');
  add(root, 'Dev', ['Overview']);
  const b = done(root, 'Later change', 'Overview');
  assert.deepEqual(add(root, 'Test', ['Overview'], { method: 'pipeline' }).reqs, [a]);
  assert.deepEqual(waiting(root).Test, [b]);
  assert.throws(() => add(root, 'Dev', ['Overview'], { method: 'pipeline' }), /first stage/);
});

test('a failed publish leaves the older one live, and its requests waiting', () => {
  const root = project([stage('Live', 1)]);
  done(root, 'Margin card', 'Overview');
  const good = add(root, undefined, ['Overview']).id;
  const b = done(root, 'Second change', 'Overview');
  add(root, undefined, ['Overview'], { result: 'failed' });
  const s = stageState(root, 'Sales');
  const cell = s.reports.find((r) => r.name === 'Overview').at.Live;
  assert.equal(cell.state, 'recorded');
  assert.equal(cell.id, good);
  assert.ok(cell.failed);
  assert.deepEqual(s.waiting.Live, [b]);
  assert.equal(s.reports.find((r) => r.name === 'Finance').at.Live.state, 'unknown');
});

test('work reopened, or changed and approved again, after a publish waits again', async () => {
  const root = project([stage('Live', 1)]);
  const a = done(root, 'Margin card', 'Overview'), b = done(root, 'Region filter', 'Overview');
  add(root, 'Live', ['Overview']);
  assert.deepEqual(waiting(root).Live, []);
  await new Promise((r) => setTimeout(r, 5));
  setStatus(root, { id: a, status: 'In Progress' });
  assert.deepEqual(waiting(root).Live, []);
  setStatus(root, { id: a, status: 'Tested' });
  assert.deepEqual(waiting(root).Live, [a]);
  changeReq(root, { id: b, reason: 'also by country', original: 'filter by region and country' });
  assert.deepEqual(waiting(root).Live, [a, b]);
  approveReq(root, { id: b, evidence: 'yes in chat' });
  assert.deepEqual(waiting(root).Live, [a, b]);
});

test('the baseline keeps older work out of waiting; internal work never waits; logged work does', () => {
  const root = project();
  done(root, 'Old work', 'Overview');
  logReq(root, { title: 'Old fix nobody labelled', objects: 'Sales[Margin]' });
  recordBaseline(root, 'Sales', ['Dev', 'Test', 'Prod']);
  assert.deepEqual(waiting(root), { Dev: [], Test: [], Prod: [] });
  logReq(root, { title: 'Tidy folders', set: { client_visible: 'no' } });
  const fix = logReq(root, { title: 'Fixed the margin', objects: 'Sales[Margin]', report: 'Overview' }).id;
  assert.deepEqual(waiting(root).Prod, [fix]);
  assert.equal(listReleases(root, 'Sales')[0].method, 'baseline');
});

test('a request on two reports is live when both are published', () => {
  const root = project([stage('Live', 1)]);
  const a = done(root, 'New logo', 'Overview, Finance');
  add(root, 'Live', ['Overview']);
  assert.deepEqual(waiting(root).Live, [a]);
  const other = done(root, 'Cost page', 'Finance');
  assert.throws(() => add(root, 'Live', ['Overview'], { reqs: [other] }), new RegExp(`${other} is about Finance, not Overview`));
  add(root, 'Live', ['Finance']);
  assert.deepEqual(waiting(root).Live, []);
});

test('check names broken fields, reports on the same model, settings and unfinished work', () => {
  const root = project([stage('Dev', 1), stage('Prod', 2, { settings: { Server: 'prod-sql', Schema: 'dbo' } })]);
  const dir = join(root, 'projects', 'Sales');
  const ok = checkRelease(root, { stage: 'Dev', reports: ['Overview'] });
  assert.equal(ok.ok, true);
  assert.ok(ok.warnings.some((w) => /^Finance reads the same model/.test(w)));
  writeFileSync(join(dir, 'model/Sales.SemanticModel/definition/expressions.tmdl'), 'expression Server = "dev-sql" meta [IsParameterQuery=true, Type="Text"]\n');
  const visual = join(dir, 'report/Overview.Report/definition/pages/p1/visuals/v1/visual.json');
  writeFileSync(visual, readFileSync(visual, 'utf8').replace('"Margin"', '"Gone"'));
  const half = addReq(root, { title: 'Half done', original: 'x', report: 'Overview' }).id;
  setStatus(root, { id: half, status: 'In Progress' });
  const untested = done(root, 'Not tested', 'Overview', 'Implemented');
  const r = checkRelease(root, { stage: 'Prod', reports: ['Overview'] });
  assert.equal(r.ok, false);
  assert.deepEqual(r.blockers, ['Overview, Overview: Sales[Gone] is not in the model']);
  assert.deepEqual(r.reqs, [untested]);
  for (const w of ['Prod needs Server = prod-sql, but the model says dev-sql', 'Prod needs Schema = dbo, but the model has no text parameter called Schema',
    `${half}: started but not finished; it may be half done in the files`, `${untested}: not tested yet`, `${untested}: not in Dev yet`]) assert.ok(r.warnings.includes(w), w);
});

test('check: a missing comment is something to look at, and a report on a published model is checked against the copy here', () => {
  const root = project([stage('Prod', 1)]);
  const dir = join(root, 'projects', 'Sales');
  writeFileSync(join(dir, 'model/Sales.SemanticModel/definition/relationships.tmdl'), 'relationship r1\n\tcrossFilteringBehavior: bothDirections\n\tfromColumn: Sales.A\n\ttoColumn: Region.A\n');
  const r = checkRelease(root, { stage: 'Prod', reports: ['Overview'] });
  assert.equal(r.ok, true);
  assert.ok(r.warnings.some((w) => /^r1: bidirectional relationship/.test(w)), r.warnings.join('\n'));

  writeFileSync(join(dir, 'report/Overview.Report/definition.pbir'), JSON.stringify({ datasetReference: { byConnection: { connectionString: 'Data Source=x;initial catalog=Sales' } } }));
  const visual = join(dir, 'report/Overview.Report/definition/pages/p1/visuals/v1/visual.json');
  const fine = checkRelease(root, { stage: 'Prod', reports: ['Overview'] });
  assert.ok(!fine.warnings.some((w) => /same model|bidirectional/.test(w))); // the model does not go out with it
  assert.ok(fine.warnings.includes('Overview reads a published model: its fields were checked against the copy in model/Sales.SemanticModel'));
  writeFileSync(visual, readFileSync(visual, 'utf8').replace('"Margin"', '"Gone"'));
  const gone = checkRelease(root, { stage: 'Prod', reports: ['Overview'] });
  assert.equal(gone.ok, true); // the published model may be newer than the copy
  assert.ok(gone.warnings.includes('Overview, Overview: Sales[Gone] is not in the copy of the model here'));
});

test('a project with only a .pbix can record by hand, and check says what it cannot see', () => {
  const root = ws();
  savePublish(root, 'Sales', { stages: [stage('Live', 1)] });
  const a = done(root, 'Margin card');
  assert.match(checkRelease(root, { reports: ['Sales pack'] }).warnings[0], /no report folder/);
  assert.deepEqual(add(root, undefined, ['Sales pack']).reqs, [a]);
  assert.deepEqual(waiting(root).Live, []);
  assert.deepEqual(stageState(root, 'Sales').reports.map((r) => r.name), ['Sales pack']);
});

test('notes hold client-visible titles only', () => {
  const root = project([stage('Live', 1, { settings: { Server: 'prod-sql' } })]);
  done(root, 'Margin card', 'Overview');
  logReq(root, { title: 'Tidied folders', report: 'Overview', set: { client_visible: 'no' } });
  add(root, 'Live', ['Overview'], { note: 'rushed before the board meeting' });
  const text = releaseNotes(root, {});
  assert.match(text, /^# Overview: what changed\n\nPublished on \d{4}-\d\d-\d\d\.\n\n- Margin card\n$/);
});

test('a stage renamed with the same workspace ID keeps its history', () => {
  const root = project([stage('Live', 1)]);
  add(root, 'Live', ['Overview']);
  savePublish(root, 'Sales', { stages: [stage('Production', 1)] });
  const at = () => stageState(root, 'Sales').reports.find((r) => r.name === 'Overview').at.Production;
  assert.equal(at().state, 'recorded');
  // The same stage name on another workspace has nothing yet, with or without an ID.
  savePublish(root, 'Sales', { stages: [{ name: 'Production', workspace: 'Elsewhere' }] });
  assert.equal(at().state, 'unknown');
  add(root, 'Production', ['Overview']);
  savePublish(root, 'Sales', { stages: [{ name: 'Production', workspace: 'Elsewhere', workspaceId: guid(7) }] });
  assert.equal(at().state, 'recorded');
});

test('pbi release: setup, check, add, list and notes', async () => {
  const root = project(null);
  assert.match((await cli(['release', 'list'], root)).out, /no publish stages. That is fine/);
  await assert.rejects(async () => { const r = await cli(['release', 'add', '--stage', 'Dev', '--report', 'Overview'], root); if (r.code) throw new Error(r.err); }, /setup first/);
  const a = done(root, 'Margin card', 'Overview');
  const s = await cli(['release', 'setup', '--stage', 'Dev=Sales Dev', '--stage', 'Prod=Sales', '--id', `Prod=${guid(9)}`, '--setting', 'Prod.Server=prod-sql'], root);
  assert.equal(s.code, 0, s.err);
  assert.match(s.out, /Prod: Sales \(0{8}-.*\), Server = prod-sql\n1 finished requests show as waiting/);
  // Naming the stages again keeps the ID and the settings.
  await cli(['release', 'setup', '--stage', 'Dev=Sales Dev', '--stage', 'Test=Sales Test', '--stage', 'Prod=Sales'], root);
  assert.equal(readPublish(root, 'Sales').stages[2].workspaceId, guid(9));
  assert.match((await cli(['release', 'check', '--stage', 'Dev', '--report', 'Overview'], root)).out, /nothing broken found in the files/);
  assert.equal((await cli(['release', 'add', '--stage', 'Dev', '--report', 'Overview'], root)).out, `recorded REL-001: Overview to Dev (${a})\n`);
  assert.match((await cli(['release', 'list'], root)).out, /Overview: Dev recorded .* · Test nothing recorded · Prod nothing recorded\n/);
  assert.match((await cli(['release', 'notes'], root)).out, /- Margin card/);
  assert.equal((await cli(['release', 'nope'], root)).code, 2);
  assert.equal((await cli(['release', 'add', '--stage', 'Dev', 'Overview'], root)).code, 2);
  assert.match((await cli(['release', '--help'], root)).out, /usage: pbi release/);
});
