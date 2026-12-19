import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ws, cli } from './req-helpers.js';
import { addReq, changeReq, linkReq, listReqs, listImpacts, readAudit, reqDir, validate, setStatus } from '../cli/lib/req.js';

const dir = (d) => reqDir(d, 'Sales');
const base = (d) => {
  addReq(d, { title: 'Margin KPI', original: 'Show gross margin.' });
  addReq(d, { title: 'Margin by region', original: 'Margin per region.', set: { depends_on: 'REQ-001' } });
};

test('a change that modifies a REQ creates IMPACT-001 with affected REQs; it never approves', async () => {
  const d = ws();
  base(d);
  addReq(d, { title: 'Net margin', original: 'Use net margin instead.' });
  const r = await cli(['req', 'change', 'REQ-003', '--reason', 'user: net replaces gross', '--set', 'supersedes=REQ-001', '--objects', 'Sales[Gross Margin], Overview page'], d);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /impact analysis IMPACT-001 created \(supersedes\)/);
  const [imp] = listImpacts(d, 'Sales');
  assert.equal(imp.meta.req, 'REQ-003');
  assert.equal(imp.meta.decision_state, 'pending');
  assert.match(imp.text, /- REQ-001 Margin KPI: target \(supersedes\)/);
  assert.match(imp.text, /- REQ-002 Margin by region: points at it \(depends_on REQ-001\)/);
  assert.match(imp.text, /- Sales\[Gross Margin\]\n- Overview page/);
  const q = listReqs(dir(d)).find((x) => x.meta.id === 'REQ-003');
  assert.equal(q.meta.impact, 'IMPACT-001');
  assert.equal(q.meta.change_state, 'proposed');
  assert.ok(validate(d).warnings.some((w) => /IMPACT-001\.md: decision pending/.test(w)));
  const dec = await cli(['req', 'impact', 'IMPACT-001', '--decision', 'user accepts: retire gross margin'], d);
  assert.equal(dec.code, 0, dec.err);
  const after = listImpacts(d, 'Sales')[0];
  assert.equal(after.meta.decision_state, 'decided');
  assert.match(after.text, /user accepts: retire gross margin/);
  assert.equal(listReqs(dir(d)).find((x) => x.meta.id === 'REQ-003').meta.change_state, 'proposed');
  assert.ok(readAudit(dir(d)).some((e) => e.type === 'impact' && e.field === 'decision'));
  assert.deepEqual(validate(d).errors, []);
});

test('add with conflicts_with creates an impact; manual impact new and objects work', async () => {
  const d = ws();
  base(d);
  const r = addReq(d, { title: 'Margin excl. freight', original: 'Exclude freight.', set: { conflicts_with: 'REQ-001' } });
  assert.equal(r.impact, 'IMPACT-001');
  const m = await cli(['req', 'impact', 'new', 'REQ-002'], d);
  assert.match(m.out, /created IMPACT-002/);
  assert.equal((await cli(['req', 'impact', 'IMPACT-002', '--objects', 'Region table'], d)).code, 0);
  assert.match(listImpacts(d, 'Sales')[1].text, /- Region table/);
  assert.equal((await cli(['req', 'impact', 'IMPACT-009', '--decision', 'x'], d)).code, 1);
  rmSync(join(dir(d), 'impact', 'IMPACT-001.md'));
  assert.ok(validate(d).errors.some((e) => /impact IMPACT-001: file missing/.test(e)));
});

test('traceability: link appends, Completed without a link warns', async () => {
  const d = ws();
  base(d);
  setStatus(d, { id: 'REQ-001', status: 'Completed', evidence: 'user confirmed in review' });
  assert.ok(validate(d).warnings.some((w) => /REQ-001\.md: Completed but no/.test(w)));
  assert.equal((await cli(['req', 'link', 'REQ-001', '--branch', 'feat/margin', '--pr', 'https://example.com/pr/7'], d)).code, 0);
  linkReq(d, { id: 'REQ-001', links: { commit: 'abc1234' } });
  linkReq(d, { id: 'REQ-001', links: { commit: 'def5678' } });
  const m = listReqs(dir(d))[0].meta;
  assert.deepEqual([m.branch, m.pr, m.commit], ['feat/margin', 'https://example.com/pr/7', 'abc1234, def5678']);
  assert.throws(() => linkReq(d, { id: 'REQ-001', links: { commit: 'abc1234' } }), /already linked/);
  assert.ok(!validate(d).warnings.some((w) => /Completed but no/.test(w)));
  assert.deepEqual(validate(d).errors, []);
  assert.match(readFileSync(join(dir(d), 'REQ-001.md'), 'utf8'), /linked pr: https:\/\/example\.com\/pr\/7/);
  assert.throws(() => changeReq(d, { id: 'REQ-002', reason: 'r', set: { commit: 'x' } }), /cannot set commit/);
});
