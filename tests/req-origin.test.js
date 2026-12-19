import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ws, cli } from './req-helpers.js';
import { addReq, changeReq, setStatus, devReq, listReqs, reqDir, validate, dashboardData, boardSummary } from '../cli/lib/req.js';

const STORY = { title: 'Monthly revenue by region', original: 'I need monthly revenue by region.', acceptance: '- 12 months' };
const meta = (d, id = 'REQ-001') => listReqs(reqDir(d, 'Sales')).find((r) => r.meta.id === id).meta;

test('priority is optional, validated and settable; origin defaults to client', () => {
  const d = ws();
  addReq(d, { ...STORY, set: { priority: 'Must' } });
  assert.equal(meta(d).priority, 'Must');
  assert.equal(meta(d).origin, 'client');
  assert.throws(() => addReq(d, { ...STORY, title: 'x', set: { priority: 'Urgent' } }), /invalid priority/);
  changeReq(d, { id: 'REQ-001', reason: 'client reprioritised', set: { priority: 'Could' } });
  assert.equal(meta(d).priority, 'Could');
});

test('client work still needs evidence; developer work does not', () => {
  const d = ws();
  addReq(d, STORY);
  assert.throws(() => setStatus(d, { id: 'REQ-001', status: 'Completed' }), /needs --evidence/);
  addReq(d, { ...STORY, title: 'Tidy measure folders', origin: 'developer', kind: 'cleanup' });
  setStatus(d, { id: 'REQ-002', status: 'Completed' });
  assert.equal(meta(d, 'REQ-002').status, 'Completed');
  assert.deepEqual(validate(d).errors, []);
  assert.equal(validate(d).warnings.some((w) => w.includes('REQ-002')), false);
  assert.throws(() => addReq(d, { ...STORY, title: 'y', origin: 'boss' }), /invalid origin/);
  assert.throws(() => addReq(d, { ...STORY, title: 'y', origin: 'developer', kind: 'magic' }), /invalid kind/);
});

test('devReq logs a completed developer change in one call and flags client-visible objects', () => {
  const d = ws();
  const a = devReq(d, { title: 'Fix margin rounding', kind: 'fix', objects: 'Sales[Margin %]' });
  const b = devReq(d, { title: 'Rename folder', kind: 'cleanup', objects: 'display folder Finance' });
  assert.equal(meta(d, a.id).status, 'Completed');
  assert.equal(meta(d, a.id).origin, 'developer');
  assert.equal(meta(d, a.id).objects, 'Sales[Margin %]');
  assert.equal(meta(d, a.id).client_visible, 'yes');
  assert.equal(meta(d, b.id).client_visible, '');
  assert.match(readFileSync(join(reqDir(d, 'Sales'), `${a.id}.md`), 'utf8'), /## Original request\n\nFix margin rounding/);
  assert.deepEqual(validate(d).errors, []);
  const dd = dashboardData(d, 'Sales');
  assert.equal(dd.awaiting.length, 0, 'developer work never waits for client approval');
  assert.equal(dd.noEvidence.length, 0);
  assert.equal(dd.devChanges.length, 2);
});

test('boardSummary counts for the band', () => {
  const d = ws();
  addReq(d, STORY);
  devReq(d, { title: 'Fix margin', kind: 'fix', objects: 'Sales[Margin]' });
  const s = boardSummary(d);
  assert.deepEqual(
    [s.total, s.open, s.awaiting, s.blocked, s.missingEvidence, s.devWeek, s.clientVisibleWeek, s.chainOk],
    [2, 1, 1, 0, 0, 1, 1, true],
  );
});

test('cli: pbi req dev and pbi req summary --json', async () => {
  const d = ws();
  const r = await cli(['req', 'dev', 'Speed up date table', '--kind', 'perf', '--objects', 'Date'], d);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /logged REQ-001 \(developer, perf\)/);
  const s = await cli(['req', 'summary', '--json'], d);
  assert.equal(s.code, 0, s.err);
  assert.equal(JSON.parse(s.out).devWeek, 1);
});
