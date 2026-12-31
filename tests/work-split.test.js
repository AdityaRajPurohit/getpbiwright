// What was asked for, what was done for it, additional works and internal work stay apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ws, cli } from './req-helpers.js';
import { addReq, approveReq, boardSummary, captureReport, changeReq, dashboardData, logReq, readAudit, reqDir, reqSummary, setStatus, validate } from '../cli/lib/req.js';
import { boardData, renderBoard } from '../cli/lib/board.js';

const ask = (d, title, o = {}) => addReq(d, { title, original: `Please: ${title}`, ...o });

test('a log goes to its request, to Additional Works or to internal', () => {
  const d = ws();
  ask(d, 'Period options'); ask(d, 'Address');
  const part = logReq(d, { title: 'New period table', for: 'REQ-001', objects: 'Period[Name]' });
  const extra = logReq(d, { title: 'Aligned the filters on all pages', objects: 'page filters' });
  const inner = logReq(d, { title: 'TIMESHEET tidied', set: { client_visible: 'no' } });
  assert.deepEqual([part.type, extra.type, inner.type], ['part', 'additional', 'internal']);
  const x = dashboardData(d, 'Sales');
  assert.deepEqual(x.reqs.map((r) => r.meta.id), ['REQ-001', 'REQ-002']);
  assert.deepEqual(x.additional.map((r) => r.meta.id), [extra.id]);
  assert.deepEqual(x.internal.map((r) => r.meta.id), [inner.id]);
  assert.deepEqual(reqSummary(d), { total: 2, open: 2 });
  assert.deepEqual(validate(d).errors, []);
  const one = boardData(d).projects[0].reqs[0];
  assert.deepEqual(one.work.map((w) => w.title), ['New period table']);
  assert.deepEqual(one.objects, ['Period[Name]'], 'objects of the work show on the request');
  assert.equal(one.client_visible, true);
  const index = readFileSync(join(reqDir(d, 'Sales'), 'INDEX.md'), 'utf8');
  assert.match(index, /## Internal \(not on the board\)\n\n.*TIMESHEET/);
  assert.match(index, /New period table \(for REQ-001\)/);
});

test('logs written before --for are sorted by the ids in their title, without touching the files', () => {
  const d = ws();
  ask(d, 'Period options'); ask(d, 'Address');
  logReq(d, { title: 'Address column (REQ-001, REQ-002)', objects: 'Loan[Address]' });
  logReq(d, { title: 'Mentions REQ-999 only', objects: 'Loan[X]' });
  const inner = logReq(d, { title: 'TIMESHEET for REQ-001', set: { client_visible: 'no' } });
  assert.equal(inner.type, 'internal', 'an id in the title does not put internal work on the board');
  const x = dashboardData(d, 'Sales');
  assert.deepEqual([...x.work.keys()], ['REQ-001', 'REQ-002']);
  assert.deepEqual(x.additional.map((r) => r.meta.title), ['Mentions REQ-999 only']);
});

test('--for needs a request that exists; --source cannot turn a log into a request', async () => {
  const d = ws();
  ask(d, 'Period options');
  assert.throws(() => logReq(d, { title: 'x', for: 'REQ-009' }), /no such requirement: REQ-009/);
  const r = await cli(['req', 'log', 'Built it', '--for', 'REQ-001', '--source', 'chat'], d);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /part of REQ-001/);
  assert.equal(dashboardData(d, 'Sales').reqs.length, 1);
});

test('the client copy holds no internal work, no work titles and only client-visible additional works', () => {
  const d = ws();
  ask(d, 'Period options');
  logReq(d, { title: 'PART-WORDS', for: 'REQ-001', objects: 'Period[Name]' });
  logReq(d, { title: 'TIMESHEET-WORDS', set: { client_visible: 'no' } });
  logReq(d, { title: 'UNMARKED-WORDS', objects: 'Staging' });
  logReq(d, { title: 'Aligned filters', objects: 'page filters' });
  const html = renderBoard(boardData(d, { client: true }));
  for (const w of ['PART-WORDS', 'TIMESHEET-WORDS', 'UNMARKED-WORDS']) assert.ok(!html.includes(w), w);
  assert.ok(html.includes('Aligned filters'));
  assert.ok(!renderBoard(boardData(d)).includes('TIMESHEET-WORDS'), 'internal work is off the own board too');
});

test('export leaves internal work out and names the type of the rest', async () => {
  const d = ws();
  ask(d, 'Period options');
  logReq(d, { title: 'TIMESHEET-WORDS', set: { client_visible: 'no' } });
  logReq(d, { title: 'Aligned filters', objects: 'page filters' });
  const r = await cli(['req', 'export', '--csv'], d);
  assert.equal(r.code, 0, r.err);
  const csv = readFileSync(join(reqDir(d, 'Sales'), 'export', 'requirements.csv'), 'utf8');
  assert.ok(!csv.includes('TIMESHEET-WORDS'));
  assert.match(csv, /Aligned filters.*Additional Works/);
});

test('not started is to do; only a change after a yes needs a new yes', () => {
  const d = ws();
  ask(d, 'A'); ask(d, 'B');
  changeReq(d, { id: 'REQ-001', reason: 'clarified', interpretation: 'clearer' });
  setStatus(d, { id: 'REQ-001', status: 'In Progress' });
  let s = boardSummary(d);
  assert.deepEqual([s.todo, s.awaiting], [1, 0], 'a clarification of unapproved work is no new yes');
  approveReq(d, { id: 'REQ-002', evidence: 'mail' });
  changeReq(d, { id: 'REQ-002', reason: 'scope', acceptance: 'new rule' });
  s = boardSummary(d);
  assert.equal(s.awaiting, 1);
  assert.equal(boardData(d).next.tone, 'waiting');
  approveReq(d, { id: 'REQ-002', evidence: 'mail 2' });
  assert.equal(boardSummary(d).awaiting, 0);
});

test('the next thing: publish before check before starting; open questions come last', () => {
  const d = ws();
  ask(d, 'Unclear', { interpretation: 'x\n\nOpen questions:\n- Which default?' });
  ask(d, 'Clear', { interpretation: 'x\n\nOpen questions:\n- Resolved 2026-01-02 (user): quarter.' });
  assert.deepEqual([boardData(d).next.tone, boardData(d).next.id], ['start', 'REQ-002']);
  setStatus(d, { id: 'REQ-001', status: 'Implemented' });
  assert.deepEqual([boardData(d).next.tone, boardData(d).next.id], ['check', 'REQ-001']);
  setStatus(d, { id: 'REQ-002', status: 'Tested' });
  assert.deepEqual([boardData(d).next.tone, boardData(d).next.id], ['publish', 'REQ-002']);
  assert.equal(boardData(d, { client: true }).next.tone, 'clear', 'the client has nothing to do');
});

test('a logged change is not counted as a captured requirement', () => {
  const d = ws();
  ask(d, 'A', { session: 's1' });
  logReq(d, { title: 'Built A', for: 'REQ-001', session: 's1' });
  assert.ok(readAudit(reqDir(d, 'Sales')).length > 2);
  assert.equal(captureReport(d, 's1', []).captured, 1);
});
