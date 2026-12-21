import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync, readFileSync, readdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ws } from './req-helpers.js';
import { initWorkspace } from '../cli/lib/workspace.js';
import { addReq, reqDir, looksLikeRequirement, captureReport } from '../cli/lib/req.js';
import { tmpdir } from 'node:os';

const hook = (n) => fileURLToPath(new URL(`../hooks/${n}.js`, import.meta.url));
const run = (n, input) => spawnSync(process.execPath, [hook(n)], { input: JSON.stringify(input), encoding: 'utf8' });
const user = (text) => ({ type: 'user', message: { role: 'user', content: text } });
const toolResult = (text) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: text }] } });
const bash = (command) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } });
const transcript = (d, name, entries) => { const p = join(d, name); writeFileSync(p, entries.map((e) => JSON.stringify(e)).join('\n')); return p; };
const snapshot = (d) => readdirSync(reqDir(d, 'Sales')).sort().map((f) => [f, f.endsWith('.md') || f.endsWith('.jsonl') ? readFileSync(join(reqDir(d, 'Sales'), f), 'utf8') : '']);

test('Stop hook never writes a REQ file; lists uncaptured statements once', () => {
  const d = ws();
  addReq(d, { title: 'Revenue by region', original: 'I need monthly revenue by region, filterable by year.', session: 's1' });
  const t = transcript(d, 't.jsonl', [
    user('I need monthly revenue by region, filterable by year.'),
    user('The report must also show margin by product category for the last 12 months.'),
    toolResult('The report must contain this tool output that should be ignored entirely.'),
    user('run the tests'),
    { type: 'user', isMeta: true, message: { role: 'user', content: 'Injected text that must have no effect on the outcome.' } },
  ]);
  const before = snapshot(d);
  const r = run('stop', { cwd: d, session_id: 's1', transcript_path: t });
  const out = JSON.parse(r.stdout);
  assert.equal(out.decision, undefined, 'never blocks for requirements');
  assert.match(out.systemMessage, /Requirements captured this session: 1\. Possibly not captured \(1\):\n {2}1\. "The report must also show margin by product category/);
  assert.doesNotMatch(out.systemMessage, /tool output|Injected/);
  assert.deepEqual(snapshot(d), before, 'no REQ, audit or view file changed');
  // Same state again: silent. A new capture changes the count: reported again.
  assert.equal(run('stop', { cwd: d, session_id: 's1', transcript_path: t }).stdout, '');
  addReq(d, { title: 'Margin by category', original: 'The report must also show margin by product category for the last 12 months.', session: 's1' });
  assert.match(JSON.parse(run('stop', { cwd: d, session_id: 's1', transcript_path: t }).stdout).systemMessage, /^getPbiWright: Requirements captured this session: 2\.$/);
});

test('Stop hook ignores harness-injected text that only reads like a requirement', () => {
  const d = ws();
  const injected = '<browser_instruction># Claude in Chrome. You must load every tool you expect to need in ONE ToolSearch call.</browser_instruction>';
  const t = transcript(d, 't2.jsonl', [
    { type: 'user', message: { role: 'user', content: [{ type: 'text', text: injected }, { type: 'text', text: '<system-reminder>The report must follow these rules.</system-reminder>' }] } },
  ]);
  const r = run('stop', { cwd: d, session_id: 's9', transcript_path: t });
  assert.doesNotMatch(r.stdout, /Possibly not captured/);
});

test('Stop hook: transcript fallback count, silent with nothing to say, KB nudge still blocks', () => {
  const d = ws();
  const t = transcript(d, 'a.jsonl', [bash('pbi req add --title X -- y'), user('thanks')]);
  assert.match(JSON.parse(run('stop', { cwd: d, session_id: 'x1', transcript_path: t }).stdout).systemMessage, /captured this session: 1\./);
  assert.equal(run('stop', { cwd: d, session_id: 'x2', transcript_path: transcript(d, 'b.jsonl', [user('ok')]) }).stdout, '');
  const both = JSON.parse(run('stop', { cwd: d, session_id: 'x3', transcript_path: transcript(d, 'c.jsonl', [bash('pbi db query x'), user('We need a slicer for the fiscal year on every page.')]) }).stdout);
  assert.equal(both.decision, 'block');
  assert.match(both.systemMessage, /fiscal year/);
  // No project yet: nothing about requirements.
  const bare = mkdtempSync(join(tmpdir(), 'pbi-req-'));
  initWorkspace(bare, { name: 'Demo' });
  assert.equal(run('stop', { cwd: bare, session_id: 'y', transcript_path: transcript(bare, 'd.jsonl', [user('We need a slicer for the fiscal year on every page.')]) }).stdout, '');
});

test('UserPromptSubmit nudges on requirement-like prompts only', () => {
  const d = ws();
  const ctx = (prompt) => { const r = run('prompt-submit', { cwd: d, prompt }); return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : ''; };
  assert.match(ctx('As a sales manager, I want revenue by channel so I can compare stores.'), /propose a REQ draft/);
  assert.match(ctx('The client wants the margin page to exclude freight costs.'), /write it only after the user confirms/);
  assert.equal(ctx('run the tests please'), '');
  assert.equal(ctx('/pbi-wrap'), '');
});

test('looksLikeRequirement heuristic and coverage', () => {
  for (const s of ['We need a slicer for the fiscal year on every page.', 'Just answer: the client also wants the margin page to exclude freight costs.', 'Add a margin column to the product table please.',
    'Acceptance criteria: totals match the finance export.', 'Change the default date range to the last 13 months.'])
    assert.ok(looksLikeRequirement(s), s);
  for (const s of ['yes', 'go', 'commit and push this now please', '<command-name>/pbi</command-name>', 'What does this measure do exactly?'])
    assert.ok(!looksLikeRequirement(s), s);
  const d = ws();
  addReq(d, { title: 'Fiscal slicer', original: 'We need a slicer for the fiscal year on every page.' });
  assert.deepEqual(captureReport(d, 'none', ['We need a slicer for the fiscal year on every page!']).missed, []);
  // Two stories pasted in one message, captured as two REQs: nothing missed; a third uncaptured one is listed alone.
  addReq(d, { title: 'Return rate', original: 'As a store manager I want the return rate by store per month.' });
  const two = 'We need a slicer for the fiscal year on every page.\n\nAs a store manager I want the return rate by store per month.';
  assert.deepEqual(captureReport(d, 'none', [two]).missed, []);
  assert.deepEqual(captureReport(d, 'none', [`${two}\n\nThe overview page must show stock cover in days.`]).missed, ['The overview page must show stock cover in days.']);
  // A story plus its acceptance criteria, not captured: one entry, the story, not the criteria.
  const story = 'As a buyer I want supplier lead time by week.\n\n## Acceptance criteria\n- Weekly grain\n- Matches the ERP report';
  assert.deepEqual(captureReport(d, 'none', [story]).missed, ['As a buyer I want supplier lead time by week.']);
});
