import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ws, cli } from './req-helpers.js';
import { boardData, bandSummary, renderBoard } from '../cli/lib/board.js';
import { startBoardServer, revision } from '../cli/lib/board-server.js';
import { savePublish, addRelease, listReleases, recordBaseline } from '../cli/lib/release.js';
import { addReq, approveReq, linkReq, readAudit, reqDir, setStatus, validate } from '../cli/lib/req.js';
import { headline } from '../hooks/band/objects.ts';

const open = [];
after(() => Promise.all(open.map((s) => s.stop())));
const guid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const dir = (root) => join(root, 'projects', 'Sales');
const stages = (root, ...names) => savePublish(root, 'Sales', { stages: names.map((name, i) => ({ name, workspace: `Zebra ${name}`, workspaceId: guid(i + 1), settings: { Quokka: `narwhal-${name}` } })) });
const two = () => { const root = ws(); cpSync(new URL('./fixtures/two-reports', import.meta.url), dir(root), { recursive: true }); return root; };
const to = (root, title, report, end) => {
  const { id } = addReq(root, { title, original: title, set: { client_visible: 'yes' }, ...(report ? { report } : {}) });
  approveReq(root, { id, evidence: 'yes in chat' });
  linkReq(root, { id, links: { commit: 'abc123' } });
  for (const status of ['Implemented', 'Tested', 'Completed'].slice(0, end)) setStatus(root, { id, status, evidence: 'checked' });
  return id;
};
const done = (root, title, report) => to(root, title, report, 3);
const sales = (root, o) => boardData(root, o).projects[0];
const band = (root) => headline(bandSummary(root), 0).text;

test('the client copy shows report names and publish dates, and nothing else about releases', () => {
  const root = two();
  stages(root, 'Wombat', 'Okapi');
  const id = done(root, 'Margin card', 'Overview');
  addRelease(root, { project: 'Sales', stage: 'Wombat', reports: ['Finance'], note: 'Pangolin note' });
  addRelease(root, { project: 'Sales', stage: 'Okapi', reports: ['Overview'], note: 'Pangolin note' });
  const p = sales(root, { client: true });
  assert.deepEqual(Object.keys(p.releases), ['published']);
  assert.deepEqual(p.releases.published.map((r) => [r.name, r.before]), [['Overview', false]], 'a report that is only in an earlier stage is not named');
  assert.equal(Object.values(sales(root).activity)[0] - Object.values(p.activity)[0], 2, 'the client activity leaves out the two publishes');
  assert.equal('goesTo' in p.reqs.find((r) => r.id === id), false);
  const words = /Zebra|00000000-0000-4000|Quokka|narwhal|Pangolin|Wombat|Okapi/;
  assert.doesNotMatch(renderBoard(boardData(root, { client: true })), words);
  assert.match(renderBoard(boardData(root)), /Wombat/);
  assert.doesNotMatch(renderBoard(boardData(root)), /00000000-0000-4000|Quokka|narwhal/, 'the own board has no use for IDs or settings either');
  writeFileSync(join(dir(root), 'publish.json'), '{ "stages": [{ "name": "Wombat" }] }');
  const broken = boardData(root, { client: true });
  assert.equal(broken.projects[0].releases, undefined);
  assert.doesNotMatch(renderBoard(broken), /Wombat|publish\.json of/);
});

test('a baseline is not shown to the client as a publish date', () => {
  const root = two();
  stages(root, 'Live');
  recordBaseline(root, 'Sales', ['Live']);
  assert.deepEqual(sales(root, { client: true }).releases.published.map((r) => r.before), [true, true]);
});

test('without publish.json nothing about releases appears; report names come with a second report', () => {
  const one = ws();
  done(one, 'A');
  const p = sales(one);
  for (const k of ['releases', 'reports']) assert.equal(k in p, false, k);
  assert.equal('report' in p.reqs[0], false);
  assert.equal(JSON.parse(JSON.stringify(p)).reqs[0].goesTo, undefined);
  assert.equal(p.next.tone, 'visible', 'finished work is told to the client as before');
  const root = two();
  done(root, 'B', 'Finance');
  done(root, 'C');
  const q = sales(root);
  assert.equal('releases' in q, false);
  assert.deepEqual(q.reports, ['Finance', 'Overview']);
  assert.deepEqual(q.reqs.map((r) => r.report).sort(), ['', 'Finance']);
});

test('each finished item waits once, for the stage it goes to next, and the next line says which', async () => {
  const root = two();
  stages(root, 'Dev', 'Test', 'Prod');
  const a = done(root, 'Margin card', 'Overview');
  const waits = () => sales(root).releases.waiting.map((w) => w.ids);
  assert.deepEqual(waits(), [[a], [], []]);
  assert.equal(band(root), 'Publish Overview to Dev');
  addRelease(root, { project: 'Sales', stage: 'Test', reports: ['Overview'] });
  assert.deepEqual(waits(), [[], [], [a]], 'straight to Test is fine: Dev is not asked for');
  assert.match((await cli(['release', 'list'], root)).out, /waiting for Dev: nothing\nwaiting for Test: nothing\nwaiting for Prod: REQ-001\n/, 'the command line says the same');
  const { next } = boardData(root);
  assert.equal(next.short, 'Publish Overview to Prod');
  assert.equal(next.text, '1 finished change is not in Prod yet.');
  assert.equal(band(root), next.short);
  addRelease(root, { project: 'Sales', stage: 'Prod', reports: ['Overview'] });
  assert.deepEqual(waits(), [[], [], []]);
  assert.notEqual(boardData(root).next.tone, 'release');
});

test('the client is told about a change only once the last stage has it', () => {
  const root = two();
  stages(root, 'Dev', 'Prod');
  done(root, 'Margin card', 'Overview');
  assert.equal(boardData(root, { client: true }).next.tone, 'clear');
  for (const stage of ['Dev', 'Prod']) addRelease(root, { project: 'Sales', stage, reports: ['Overview'] });
  assert.equal(boardData(root, { client: true }).next.tone, 'visible');
  writeFileSync(join(dir(root), 'publish.json'), '{');
  assert.equal(boardData(root, { client: true }).next.tone, 'clear', 'with unreadable stages nobody can tell');
});

test('a finished change that names no report asks for it instead of guessing', () => {
  const root = two();
  stages(root, 'Live');
  done(root, 'Colours');
  const { next } = boardData(root);
  assert.equal(next.short, 'Publish to Live');
  assert.match(next.text, /1 of them does not say which report/);
  for (const r of ['Overview', 'Finance']) done(root, `On ${r}`, r);
  const both = boardData(root).next;
  assert.equal(both.short, 'Publish Finance and Overview to Live', 'every report that waits for this stage is named');
  assert.match(both.text, /^3 finished changes.* 1 of them/);
});

test('tested work: publish it to the next stage, or mark it done when it is already there', () => {
  const root = two();
  stages(root, 'Live');
  to(root, 'Margin', 'Overview', 2);
  assert.match(boardData(root).next.text, /Publish it to Live/);
  assert.equal(band(root), 'Publish to Live: REQ-001 Margin');
  addRelease(root, { project: 'Sales', stage: 'Live', reports: ['Overview'] });
  assert.equal(boardData(root).next.tone, 'finish');
  assert.match(band(root), /mark as done: REQ-001/);
});

test('a failed publish and a broken publish.json are named, and the board still opens', () => {
  const root = two();
  stages(root, 'Live');
  addRelease(root, { project: 'Sales', stage: 'Live', reports: ['Finance'], result: 'failed' });
  assert.equal(band(root), 'Publish Finance to Live again');
  writeFileSync(join(dir(root), 'releases', 'REL-002.md'), 'not a release');
  assert.equal(sales(root).releases.history.length, 1);
  writeFileSync(join(dir(root), 'publish.json'), '{ "stages": [');
  const d = boardData(root);
  assert.match(d.projects[0].releases.error, /not valid JSON/);
  assert.match(d.next.text, /publish\.json of Sales/);
  assert.equal(band(root), 'Correct publish.json');
  assert.ok(renderBoard(d).length > 1000);
});

test('the live board records a publish, refreshes, and refuses what it should', async () => {
  const root = two();
  stages(root, 'Dev', 'Prod');
  const id = done(root, 'Margin card', 'Overview');
  const s = await startBoardServer(root); open.push(s);
  const post = async (body) => { const r = await fetch(`http://127.0.0.1:${s.port}/api/release`, { method: 'POST', headers: { 'X-Pbi-Token': s.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ project: 'Sales', stage: 'Dev', reports: ['Overview'], ...body }) }); return { code: r.status, ...(await r.json()) }; };
  for (const bad of [{ method: 'baseline' }, { method: 'agent' }, { reports: 'Overview' }, { reports: [] }, { reports: [{}] }, { reports: ['Nope'] }, { stage: 'Nope' }, { stage: '' }, { note: 'password=hunter22' }]) assert.equal((await post(bad)).code, 400, JSON.stringify(bad));
  assert.equal(existsSync(join(dir(root), 'releases', 'REL-001.md')), false);
  const before = revision(root);
  const ok = await post({ reports: ['Overview', 'Finance'], note: 'First one' });
  assert.equal(ok.code, 200, ok.error);
  assert.match(ok.message, /Overview, Finance to Dev, with 1 finished change/);
  assert.notEqual(revision(root), before);
  const [rel] = listReleases(root, 'Sales');
  assert.deepEqual([rel.reports, rel.reqs, rel.method], [['Overview', 'Finance'], [id], 'desktop']);
  const event = readAudit(reqDir(root, 'Sales')).at(-1);
  assert.deepEqual([event.type, event.source, event.session, event.actor], ['release', 'board', '', 'user']);
  assert.deepEqual(validate(root).errors, []);
  const now = revision(root);
  stages(root, 'Dev', 'Test', 'Prod');
  assert.notEqual(revision(root), now, 'a change to the stages shows on the live board');
});
