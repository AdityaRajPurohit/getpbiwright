import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ws, cli } from './req-helpers.js';
import { addReq, logReq, setHold } from '../cli/lib/req.js';
import { boardData, recordSession, writeBoards, renderBoard, LEDGER_COLS } from '../cli/lib/board.js';

const STORY = { title: 'Monthly revenue by region', original: 'I need monthly revenue by region.', acceptance: '- 12 months' };
const home = () => mkdtempSync(join(tmpdir(), 'pbi-home-'));
const ROW = { key: 's1', started: '2026-12-19 10:00', name: 'Fix margin for Contoso', wall_min: 30, agent_min: 12, turns: 4,
  cost_usd: 0.5, tokens_total: 1000, tokens_output: 100, reqs_touched: 'REQ-001', objects_touched: 'Sales[Margin]',
  done: 1, client_visible: 1, validate: 'ok', level: 'full', model: 'opus' };

test('boardData: requests and additional works apart, matrices inputs and the next action', () => {
  const d = ws();
  addReq(d, { ...STORY, set: { priority: 'Must' } });
  addReq(d, { ...STORY, title: 'Year slicer' });
  setHold(d, { id: 'REQ-002', hold: 'blocked', reason: 'waiting on data' });
  logReq(d, { title: 'Fix margin rounding', kind: 'fix', objects: 'Sales[Margin]' });
  const b = boardData(d, { home: home() });
  const p = b.projects[0];
  assert.equal(p.name, 'Sales');
  assert.deepEqual(p.reqs.map((r) => [r.id, r.priority, r.kind]), [['REQ-001', 'Must', ''], ['REQ-002', '', '']]);
  assert.deepEqual(p.additional.map((r) => [r.id, r.kind]), [['REQ-003', 'fix']]);
  assert.deepEqual(p.additional[0].objects, ['Sales[Margin]']);
  assert.equal(p.additional[0].client_visible, true);
  assert.equal(b.summary.blocked, 1);
  assert.equal(b.chainOk, true);
  assert.match(b.next.text, /REQ-002/);
  assert.equal(b.next.tone, 'blocked');
  const today = new Date().toISOString().slice(0, 10);
  assert.ok(p.activity[today] >= 5);
});

test('client view carries no sessions, cost or tokens', () => {
  const d = ws(); const h = home();
  recordSession(d, ROW, { home: h });
  assert.equal(boardData(d, { home: h }).sessions.length, 1);
  const c = boardData(d, { home: h, client: true });
  assert.deepEqual(c.sessions, []);
  assert.equal(JSON.stringify(c).includes('cost_usd'), false);
});

test('recordSession upserts by key; the global copy keeps no task name or object names', () => {
  const d = ws(); const h = home();
  recordSession(d, ROW, { home: h });
  recordSession(d, { ...ROW, turns: 6 }, { home: h });
  const local = readFileSync(join(d, '.getpbiwright', 'ledger.csv'), 'utf8').trim().split('\n');
  assert.equal(local[0], LEDGER_COLS.join(','));
  assert.equal(local.length, 2, 'one row per session key');
  assert.match(local[1], /Fix margin for Contoso/);
  const g = readFileSync(join(h, 'ledger', `${d.split(/[\\/]/).pop()}.csv`), 'utf8');
  assert.equal(g.includes('Contoso'), false);
  assert.equal(g.includes('Sales[Margin]'), false);
  assert.match(g, /,6,/);
});

test('writeBoards writes the workspace and global boards; the global one holds no REQ titles', () => {
  const d = ws(); const h = home();
  addReq(d, STORY);
  recordSession(d, ROW, { home: h });
  const r = writeBoards(d, { home: h });
  assert.ok(existsSync(r.workspace) && existsSync(r.global));
  assert.match(readFileSync(r.workspace, 'utf8'), /Monthly revenue by region/);
  const g = readFileSync(r.global, 'utf8');
  assert.equal(g.includes('Monthly revenue'), false);
  assert.equal(g.includes('Contoso'), false);
});

test('renderBoard cannot be broken out of by data', () => {
  const html = renderBoard({ kind: 'workspace', x: '</script><script>alert(1)</script>' });
  assert.equal(html.includes('</script><script>alert(1)'), false);
});

test('cli: pbi board and pbi board record', async () => {
  const d = ws(); const h = home();
  process.env.GETPBIWRIGHT_HOME = h;
  try {
    let r = await cli(['board', 'record', JSON.stringify(ROW)], d);
    assert.equal(r.code, 0, r.err);
    r = await cli(['board', '--client'], d);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /board-client\.html/);
    const html = readFileSync(join(d, '.getpbiwright', 'board-client.html'), 'utf8');
    const data = JSON.parse(html.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/)[1]);
    assert.deepEqual(data.sessions, []);
    assert.equal(data.client, true);
  } finally { delete process.env.GETPBIWRIGHT_HOME; }
});

test('next line names the project when visible changes span more than one project', () => {
  const d = ws(['Sales', 'Ops']);
  logReq(d, { project: 'Sales', title: 'Margin fix', objects: 'Sales[Margin]' });
  logReq(d, { project: 'Ops', title: 'Stock fix', objects: 'Stock[Days]' });
  const b = boardData(d);
  assert.equal(b.next.tone, 'visible');
  assert.match(b.next.text, /Ops: Stock fix, Sales: Margin fix/);
  const one = ws(['Sales']);
  logReq(one, { project: 'Sales', title: 'Margin fix', objects: 'Sales[Margin]' });
  assert.match(boardData(one).next.text, /\(Margin fix\)/);
});

test('the page script parses, and the client copy holds no wording, history or inbox', async () => {
  const { Script } = await import('node:vm');
  const d = ws();
  addReq(d, { title: 'Margin', original: 'SECRET-WORDS', interpretation: 'AGENT-NOTE', acceptance: 'RULE-TEXT' });
  const html = renderBoard(boardData(d, { client: true }));
  new Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
  for (const w of ['SECRET-WORDS', 'AGENT-NOTE', 'RULE-TEXT', '"inbox"', '"history"', '"nextStep"']) assert.ok(!html.match(/<script id="data"[^>]*>([\s\S]*?)<\/script>/)[1].includes(w), w);
});

test('proof added from the board joins what is there; a hold keeps its reason', async () => {
  const { addEvidence, approveReq, setHold } = await import('../cli/lib/req.js');
  const d = ws();
  addReq(d, { title: 'Margin', original: 'x' });
  approveReq(d, { id: 'REQ-001', evidence: 'yes by mail' });
  addEvidence(d, { id: 'REQ-001', evidence: 'totals checked' });
  setHold(d, { id: 'REQ-001', hold: 'blocked', reason: 'gateway access' });
  const r = boardData(d).projects[0].reqs[0];
  assert.equal(r.evidence, 'yes by mail; totals checked');
  assert.equal(r.holdReason, 'gateway access');
});
