import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ws, cli } from './req-helpers.js';
import { addReq, changeReq, setStatus, logReq, listReqs, reqDir, validate, dashboardData, boardSummary } from '../cli/lib/req.js';

const STORY = { title: 'Monthly revenue by region', original: 'I need monthly revenue by region.', acceptance: '- 12 months' };
const meta = (d, id = 'REQ-001') => listReqs(reqDir(d, 'Sales')).find((r) => r.meta.id === id).meta;

test('priority and kind are optional, validated and settable; there is no origin field', () => {
  const d = ws();
  addReq(d, { ...STORY, kind: 'feature', set: { priority: 'Must' } });
  assert.equal(meta(d).priority, 'Must');
  assert.equal(meta(d).kind, 'feature');
  assert.equal('origin' in meta(d), false);
  assert.throws(() => addReq(d, { ...STORY, title: 'x', set: { priority: 'Urgent' } }), /invalid priority/);
  assert.throws(() => addReq(d, { ...STORY, title: 'y', kind: 'magic' }), /invalid kind/);
  changeReq(d, { id: 'REQ-001', reason: 'reprioritised', set: { priority: 'Could' } });
  assert.equal(meta(d).priority, 'Could');
});

test('same light rule for all work: finishing needs no evidence, missing proof is shown, not refused', () => {
  const d = ws();
  addReq(d, STORY);
  setStatus(d, { id: 'REQ-001', status: 'Completed' });
  assert.equal(meta(d).status, 'Completed');
  assert.deepEqual(validate(d).errors, []);
  assert.ok(validate(d).warnings.some((w) => /REQ-001.*Completed but no/.test(w)));
  assert.equal(dashboardData(d, 'Sales').noEvidence.length, 1);
  // An approval claim still needs the user's yes.
  addReq(d, { ...STORY, title: 'b' });
  assert.throws(() => setStatus(d, { id: 'REQ-002', status: 'Approved' }), /needs --evidence/);
});

test('logReq records finished work in one call and flags client-visible objects', () => {
  const d = ws();
  const a = logReq(d, { title: 'Fix margin rounding', kind: 'fix', objects: 'Sales[Margin %]' });
  const b = logReq(d, { title: 'Rename folder', kind: 'cleanup', objects: 'display folder Finance' });
  assert.equal(meta(d, a.id).status, 'Completed');
  assert.equal(meta(d, a.id).objects, 'Sales[Margin %]');
  assert.equal(meta(d, a.id).client_visible, 'yes');
  assert.equal(meta(d, b.id).client_visible, '');
  assert.match(readFileSync(join(reqDir(d, 'Sales'), `${a.id}.md`), 'utf8'), /## Original request\n\nFix margin rounding/);
  assert.deepEqual(validate(d).errors, []);
  assert.equal(dashboardData(d, 'Sales').awaiting.length, 0, 'finished work waits for nothing');
});

test('boardSummary counts requests, and additional works beside them', () => {
  const d = ws();
  addReq(d, STORY);
  logReq(d, { title: 'Fix margin', kind: 'fix', objects: 'Sales[Margin]' });
  const s = boardSummary(d);
  assert.deepEqual(
    [s.total, s.open, s.todo, s.awaiting, s.blocked, s.missingEvidence, s.doneWeek, s.additionalWeek, s.clientVisibleWeek, s.chainOk],
    [1, 1, 1, 0, 0, 0, 0, 1, 1, true],
  );
});

test('cli: pbi req log and pbi req summary --json', async () => {
  const d = ws();
  const r = await cli(['req', 'log', 'Speed up date table', '--kind', 'perf', '--objects', 'Date'], d);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /logged REQ-001 \(perf, Completed\)/);
  const s = await cli(['req', 'summary', '--json'], d);
  assert.equal(s.code, 0, s.err);
  assert.equal(JSON.parse(s.out).additionalWeek, 1);
  assert.equal((await cli(['req', 'add', '--title', 'x', '--origin', 'client', '--', 'words'], d)).code, 2, '--origin is gone');
});

test('cli: pbi req log --client-visible no overrides the object rule; a bad value is a usage error', async () => {
  const d = ws();
  const r = await cli(['req', 'log', 'Reason lines on 8 measures', '--objects', 'Sales[Margin]', '--client-visible', 'no'], d);
  assert.equal(r.code, 0, r.err);
  assert.equal(meta(d).client_visible, 'no');
  await cli(['req', 'log', 'Real change', '--objects', 'Sales[Margin]'], d);
  assert.equal(meta(d, 'REQ-002').client_visible, 'yes');
  assert.equal((await cli(['req', 'log', 'x', '--client-visible', 'maybe'], d)).code, 2);
});
