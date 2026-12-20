import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ws, cli } from './req-helpers.js';
import {
  addReq, changeReq, setStatus, approveReq, setHold, linkReq, listReqs, readAudit, reqDir, reqSummary, validate,
  parseReq, renderReq, resolveProject,
} from '../cli/lib/req.js';

const dir = (d, p = 'Sales') => reqDir(d, p);
const STORY = { title: 'Monthly revenue by region', original: 'I need monthly revenue by region, filterable by year.', acceptance: '- Shows 12 months\n- Region slicer' };

test('add writes one REQ file + create event; state rebuilds from files alone', async () => {
  const d = ws();
  const r = addReq(d, { ...STORY, session: 's1', actor: 'claude' });
  assert.equal(r.id, 'REQ-001');
  const text = readFileSync(join(dir(d), 'REQ-001.md'), 'utf8');
  assert.match(text, /^---\nid: REQ-001\ntitle: Monthly revenue by region\nstatus: New\nversion: 1\nchange_state: proposed/);
  assert.match(text, /## Original request\n\nI need monthly revenue by region, filterable by year\./);
  assert.match(text, /\[NOTES\.md\]\(\.\.\/NOTES\.md\)/);
  const ev = readAudit(dir(d));
  assert.equal(ev.length, 1);
  assert.deepEqual([ev[0].type, ev[0].req_id, ev[0].session, ev[0].actor], ['create', 'REQ-001', 's1', 'claude']);
  assert.match(ev[0].ts, /^\d{4}-\d{2}-\d{2}T.*Z$/);
  // Generated views can be deleted and rebuilt: the REQ files are the only state.
  const idx = join(dir(d), 'INDEX.md');
  assert.match(readFileSync(idx, 'utf8'), /1 requirements · 1 open/);
  writeFileSync(idx, 'garbage');
  assert.equal((await cli(['req', 'index'], d)).code, 0);
  assert.match(readFileSync(idx, 'utf8'), /\| \[REQ-001\]\(REQ-001\.md\) \| Monthly revenue by region \| New \| 1 \| proposed/);
  assert.deepEqual(reqSummary(d), { total: 1, open: 1 });
  assert.deepEqual(validate(d).errors, []);
});

test('change bumps the version, keeps the old text under History, logs events', () => {
  const d = ws();
  addReq(d, STORY);
  const r = changeReq(d, { id: 'REQ-001', reason: 'user asked for quarters too', original: 'I need monthly and quarterly revenue by region.', set: { title: 'Revenue by region (month, quarter)' } });
  assert.equal(r.version, 2);
  const q = listReqs(dir(d))[0];
  assert.equal(q.meta.version, '2');
  assert.equal(q.meta.title, 'Revenue by region (month, quarter)');
  assert.equal(q.sections['Original request'], 'I need monthly and quarterly revenue by region.');
  assert.match(q.history, /### v1 .*replaced by v2.*user asked for quarters too/);
  assert.match(q.history, /#### Original request \(v1\)\n\nI need monthly revenue by region, filterable by year\./);
  assert.match(q.history, /- title: Monthly revenue by region → Revenue by region/);
  const types = readAudit(dir(d)).map((e) => `${e.type}:${e.field}`);
  assert.deepEqual(types, ['create:', 'version:version', 'change:title', 'change:Original request']);
  assert.throws(() => changeReq(d, { id: 'REQ-001', reason: 'x', original: 'I need monthly and quarterly revenue by region.' }), /no change/);
  assert.throws(() => changeReq(d, { id: 'REQ-001', original: 'y' }), /--reason/);
  assert.deepEqual(validate(d).errors, []);
});

test('evidence gates: Completed/Approved refused without evidence; never invented', async () => {
  const d = ws();
  addReq(d, STORY);
  assert.throws(() => setStatus(d, { id: 'REQ-001', status: 'Completed' }), /needs --evidence/);
  assert.throws(() => setStatus(d, { id: 'REQ-001', status: 'Approved' }), /needs --evidence/);
  assert.throws(() => setStatus(d, { id: 'REQ-001', status: 'Done' }), /invalid status/);
  const c = await cli(['req', 'status', 'REQ-001', 'Completed'], d);
  assert.equal(c.code, 1);
  assert.match(c.err, /needs --evidence/);
  assert.equal(listReqs(dir(d))[0].meta.status, 'New');
  setStatus(d, { id: 'REQ-001', status: 'In Progress' });
  setStatus(d, { id: 'REQ-001', status: 'Completed', evidence: 'PR 12 merged, tests green' });
  const m = listReqs(dir(d))[0].meta;
  assert.equal(m.status, 'Completed');
  assert.equal(m.evidence, 'PR 12 merged, tests green');
  assert.throws(() => approveReq(d, { id: 'REQ-001' }), /needs --evidence/);
  assert.throws(() => addReq(d, { ...STORY, title: 'b', approved: true }), /needs --evidence/);
  // Completed without a link is a warning, a hand-set status an error.
  assert.ok(validate(d).warnings.some((w) => /Completed but no/.test(w)));
  linkReq(d, { id: 'REQ-001', links: { pr: 'https://example.com/pr/12' } });
  assert.ok(!validate(d).warnings.some((w) => /Completed but no/.test(w)));
  const p = join(dir(d), 'REQ-001.md');
  writeFileSync(p, readFileSync(p, 'utf8').replace('status: Completed', 'status: Tested'));
  assert.ok(validate(d).errors.some((e) => /audit\.jsonl says Completed/.test(e)));
});

test('two parallel adds get different IDs and a valid audit chain', async () => {
  const d = ws();
  const bin = fileURLToPath(new URL('../cli/pbi.js', import.meta.url));
  const one = (n) => new Promise((res) => {
    const c = spawn(process.execPath, [bin, 'req', 'add', '--title', `Parallel ${n}`, '--', `words ${n}`], { cwd: d });
    let out = '';
    c.stdout.on('data', (b) => (out += b));
    c.on('close', (code) => res({ code, out }));
  });
  const rs = await Promise.all([1, 2, 3, 4].map(one));
  assert.deepEqual(rs.map((r) => r.code), [0, 0, 0, 0]);
  const ids = rs.map((r) => r.out.match(/REQ-\d+/)[0]);
  assert.equal(new Set(ids).size, 4);
  assert.equal(readdirSync(dir(d)).filter((f) => /^REQ-\d+\.md$/.test(f)).length, 4);
  assert.equal(readAudit(dir(d)).length, 4);
  assert.deepEqual(validate(d).errors, []);
  assert.ok(!existsSync(join(dir(d), '.audit.lock')));
});

test('parallel changes to one REQ never lose an update', async () => {
  const d = ws();
  addReq(d, STORY);
  const bin = fileURLToPath(new URL('../cli/pbi.js', import.meta.url));
  const one = (n) => new Promise((res) => {
    const c = spawn(process.execPath, [bin, 'req', 'change', 'REQ-001', '--reason', `edit ${n}`, '--interpretation', `version from ${n}`], { cwd: d });
    c.on('close', res);
  });
  assert.deepEqual(await Promise.all([1, 2, 3, 4].map(one)), [0, 0, 0, 0]);
  const q = listReqs(dir(d))[0];
  assert.equal(q.meta.version, '5');
  assert.equal((q.history.match(/^### v\d/gm) ?? []).length, 5);
  assert.deepEqual(validate(d).errors, []);
});

test('tampering with audit.jsonl fails validate', async () => {
  const d = ws();
  addReq(d, STORY);
  addReq(d, { ...STORY, title: 'Second' });
  const p = join(dir(d), 'audit.jsonl');
  const good = readFileSync(p, 'utf8');
  writeFileSync(p, good.replace('Second', 'Sneaky'));
  let v = await cli(['req', 'validate'], d);
  assert.equal(v.code, 1);
  assert.match(v.out, /hash mismatch/);
  writeFileSync(p, good.split('\n').slice(1).join('\n'));
  assert.match((await cli(['req', 'validate'], d)).out, /chain broken/);
  writeFileSync(p, good);
  v = await cli(['req', 'validate'], d);
  assert.equal(v.code, 0, v.out);
});

test('credentials are refused everywhere', () => {
  const d = ws();
  assert.throws(() => addReq(d, { ...STORY, original: 'connect with password=hunter2secret' }), /credential/);
  assert.throws(() => addReq(d, { ...STORY, original: 'token ghp_abcdefghijklmnopqrstuvwxyz0123' }), /credential/);
  addReq(d, STORY);
  assert.throws(() => setStatus(d, { id: 'REQ-001', status: 'Approved', evidence: 'api_key: abcdef123456' }), /credential/);
  assert.equal(readAudit(dir(d)).length, 1);
});

test('projects: _template skipped, several need --project, hold and relations validated', async () => {
  const d = ws(['Sales', 'Ops']);
  assert.throws(() => resolveProject(d), /several projects/);
  assert.throws(() => addReq(d, STORY), /several projects/);
  addReq(d, { ...STORY, project: 'Ops' });
  assert.throws(() => addReq(d, { ...STORY, project: 'Ops', set: { enhances: 'nope' } }), /not a REQ id/);
  addReq(d, { ...STORY, project: 'Ops', title: 'Drill', set: { enhances: 'REQ-001' } });
  setHold(d, { project: 'Ops', id: 'REQ-002', hold: 'deferred', reason: 'after go-live' });
  assert.equal(listReqs(dir(d, 'Ops'))[1].meta.hold, 'deferred');
  assert.throws(() => setHold(d, { project: 'Ops', id: 'REQ-002', hold: 'later' }), /invalid hold/);
  assert.deepEqual(reqSummary(d), { total: 2, open: 2 });
  assert.equal((await cli(['req', 'add', '--title', 'x', '--', 'y'], d)).code, 1);
  const r = await cli(['req', 'add', '--project', 'Sales', '--title', 'From CLI', 'words', 'without', 'dashes'], d);
  assert.equal(r.code, 0, r.err);
  assert.equal(listReqs(dir(d))[0].sections['Original request'], 'words without dashes');
  assert.equal((await cli(['req', 'add', '--bogus', 'x'], d)).code, 2);
  assert.equal((await cli(['req'], d)).code, 2);
});

test('parse/render round-trip keeps verbatim text and " #" in values', () => {
  const r = {
    meta: { id: 'REQ-009', title: 'Fix PR #12 follow-up', status: 'New', version: '1', change_state: 'proposed' },
    sections: { 'Original request': 'Line 1\n\n### a heading the user typed\nLine # 3', 'Interpretation (AI)': '', 'Acceptance criteria': '- a' },
    history: '### v1 (2026-12-19, proposed)',
  };
  const back = parseReq(renderReq(r).replace(/\n/g, '\r\n'));
  assert.equal(back.meta.title, 'Fix PR #12 follow-up');
  assert.deepEqual(back.sections, r.sections);
  assert.equal(back.history, r.history);
});

test('session-start reports requirements and the session id', () => {
  const d = ws();
  addReq(d, STORY);
  addReq(d, { ...STORY, title: 'Two' });
  setStatus(d, { id: 'REQ-002', status: 'Deprecated' });
  const hook = fileURLToPath(new URL('../hooks/session-start.js', import.meta.url));
  return new Promise((res) => {
    const c = spawn(process.execPath, [hook]);
    let out = '';
    c.stdout.on('data', (b) => (out += b));
    c.on('close', () => {
      const ctx = JSON.parse(out).hookSpecificOutput.additionalContext;
      assert.match(ctx, /Requirements: 2 \(1 open\)\./);
      assert.match(ctx, /Session: abc-123 \(pass --session to pbi req\)\./);
      res();
    });
    c.stdin.end(JSON.stringify({ cwd: d, session_id: 'abc-123' }));
  });
});
