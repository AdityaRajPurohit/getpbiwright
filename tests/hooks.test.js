import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, utimesSync, readdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initWorkspace } from '../cli/lib/workspace.js';
import { addFact, listFacts, recallLines } from '../cli/lib/kb.js';
import { getLevel, setLevel, startSession, getSession, markNudged } from '../cli/lib/state.js';
import { main } from '../cli/pbi.js';

const hook = (n) => fileURLToPath(new URL(`../hooks/${n}.js`, import.meta.url));
const run = (n, input) => spawnSync(process.execPath, [hook(n)], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8' });
const ws = () => { const d = mkdtempSync(join(tmpdir(), 'pbi-h-')); initWorkspace(d, { name: 'T' }); return d; };
const NAMES = ['session-start', 'prompt-submit', 'stop', 'statusline'];

test('junk stdin and no workspace: exit 0, silent', () => {
  const bare = mkdtempSync(join(tmpdir(), 'pbi-bare-'));
  for (const n of NAMES) for (const input of ['not json', '', { cwd: bare, prompt: '/pbi lite', session_id: 's' }]) {
    const r = run(n, input);
    assert.equal(r.status, 0, n); assert.equal(r.stdout, '', n); assert.equal(r.stderr, '', n);
  }
});

test('prompt-submit mode switches', () => {
  const d = ws();
  assert.match(JSON.parse(run('prompt-submit', { cwd: d, prompt: '/pbi strict' }).stdout).hookSpecificOutput.additionalContext, /level: strict/);
  assert.equal(getLevel(d), 'strict');
  run('prompt-submit', { cwd: d, prompt: ' Stop PBI ' });
  assert.equal(getLevel(d), 'off');
  assert.match(JSON.parse(run('prompt-submit', { cwd: d, prompt: '/pbi' }).stdout).hookSpecificOutput.additionalContext, /level: full/);
  assert.equal(getLevel(d), 'full');
  setLevel(d, 'strict');
  assert.match(JSON.parse(run('prompt-submit', { cwd: d, prompt: 'pbi' }).stdout).hookSpecificOutput.additionalContext, /level: strict/);
  assert.equal(getLevel(d), 'strict');
  run('prompt-submit', { cwd: d, prompt: 'normal mode' });
  assert.equal(getLevel(d), 'off');
  assert.equal(run('prompt-submit', { cwd: d, prompt: 'why is StageName blank' }).stdout, '');
});

test('prompt-submit KB recall', () => {
  const d = ws();
  addFact(d, { type: 'column-meaning', subject: 'vw_Opportunity.StageName', body: 'Sales stage label', source: 't' });
  const out = JSON.parse(run('prompt-submit', { cwd: d, prompt: 'why is StageName blank' }).stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(out.hookSpecificOutput.additionalContext, /^KB matches:\n- vw_Opportunity\.StageName: Sales stage label/);
  assert.equal(run('prompt-submit', { cwd: d, prompt: 'stage report' }).stdout, '');
  assert.equal(run('prompt-submit', { cwd: d, prompt: 'why is MyStageName blank' }).stdout, '');
});

test('recallLines: whole word, metachar-safe, max 10', () => {
  const d = ws();
  addFact(d, { type: 'gotcha', subject: 'C++ (x)', body: 'b', source: 't' });
  assert.deepEqual(recallLines(d, 'use C++ (x) here').length, 1);
  assert.deepEqual(recallLines(d, 'nothing'), []);
  for (let i = 0; i < 12; i++) addFact(d, { type: 'rule', subject: `Foo${i}`, body: 'b', source: 't' });
  assert.equal(recallLines(d, Array.from({ length: 12 }, (_, i) => `Foo${i}`).join(' ')).length, 10);
});

const transcript = (d, name, items) => {
  const p = join(d, name);
  writeFileSync(p, ['garbage', ...items.map((c) => JSON.stringify({ type: 'assistant', message: { content: [c] } }))].join('\n'));
  return p;
};
const bash = (command) => ({ type: 'tool_use', name: 'Bash', input: { command } });

test('stop nudges once, not when fact recorded', () => {
  const d = ws();
  const t = transcript(d, 't1.jsonl', [bash('sqlcmd -S . -Q "select 1"')]);
  const input = { cwd: d, session_id: 's1', transcript_path: t };
  assert.equal(JSON.parse(run('stop', input).stdout).decision, 'block');
  assert.equal(run('stop', input).stdout, '');
  const t2 = transcript(d, 't2.jsonl', [bash('sqlcmd -Q x'), bash('pbi kb add --type gotcha')]);
  assert.equal(run('stop', { cwd: d, session_id: 's2', transcript_path: t2 }).stdout, '');
  const t3 = transcript(d, 't3.jsonl', [{ type: 'tool_use', name: 'Edit', input: { file_path: 'C:\\x\\a.tmdl' } }]);
  assert.equal(JSON.parse(run('stop', { cwd: d, session_id: 's3', transcript_path: t3 }).stdout).decision, 'block');
  const t4 = transcript(d, 't4.jsonl', [bash('sqlcmd -Q q'), { type: 'tool_use', name: 'Write', input: { file_path: 'C:\\w\\kb\\facts\\x.md' } }]);
  assert.equal(run('stop', { cwd: d, session_id: 's4', transcript_path: t4 }).stdout, '');
  assert.equal(run('stop', { cwd: d, session_id: 's5', transcript_path: t, stop_hook_active: true }).stdout, '');
  assert.equal(run('stop', { cwd: d, session_id: 's6', transcript_path: join(d, 'missing') }).stdout, '');
});

test('stop counts the PowerShell tool', () => {
  const d = ws();
  const ps = (command) => ({ type: 'tool_use', name: 'PowerShell', input: { command } });
  const t = transcript(d, 'p.jsonl', [ps('Invoke-Sqlcmd -Query x')]);
  assert.equal(JSON.parse(run('stop', { cwd: d, session_id: 'p1', transcript_path: t }).stdout).decision, 'block');
  const t2 = transcript(d, 'p2.jsonl', [ps('Invoke-Sqlcmd -Query x'), ps('pbi kb add --type gotcha')]);
  assert.equal(run('stop', { cwd: d, session_id: 'p2', transcript_path: t2 }).stdout, '');
  writeFileSync(join(d, '.getpbiwright', 'state.json'), '{corrupt');
  assert.equal(JSON.parse(run('stop', { cwd: d, session_id: 'p3', transcript_path: t }).stdout).decision, 'block');
  assert.ok(existsSync(join(d, '.getpbiwright', 'state.json.corrupt')));
});

test('stop does nothing when off', () => {
  const d = ws(); setLevel(d, 'off');
  const t = transcript(d, 't.jsonl', [bash('sqlcmd -Q x')]);
  assert.equal(run('stop', { cwd: d, session_id: 's', transcript_path: t }).stdout, '');
});

test('session-start context and state', () => {
  const d = ws();
  const out = JSON.parse(run('session-start', { cwd: d, session_id: 'a' }).stdout).hookSpecificOutput;
  assert.equal(out.hookEventName, 'SessionStart');
  assert.match(out.additionalContext, /Level: full\. KB: 0 facts\./);
  assert.ok(out.additionalContext.length <= 9500);
  assert.ok(getSession(d, 'a').startedMs > 0);
});

test('session-start mentions saved state only for projects whose NOTES.md has State or Next step', async () => {
  const { mkdirSync } = await import('node:fs');
  const d = ws();
  for (const [p, notes] of [['Alpha', '## State\nmodel half done\n\n## Next step\nfinish measures\n'], ['Empty', '## State\n\n## Decisions\n\n## Open items\n\n## Next step\n']]) {
    mkdirSync(join(d, 'projects', p), { recursive: true });
    writeFileSync(join(d, 'projects', p, 'NOTES.md'), notes);
  }
  const ctx = JSON.parse(run('session-start', { cwd: d, session_id: 'r' }).stdout).hookSpecificOutput.additionalContext;
  assert.match(ctx, /Saved state: projects\/Alpha\/NOTES\.md \(saved \d{4}-\d{2}-\d{2}\)\. If the user says resume/);
  assert.doesNotMatch(ctx, /projects\/Empty\/NOTES/);
  assert.doesNotMatch(ctx, /model half done/, 'the notes themselves are not injected');
});

test('session-start says rules are loaded twice when CLAUDE.md still holds our block', () => {
  const d = ws();
  const ctx = () => JSON.parse(run('session-start', { cwd: d, session_id: 'z' }).stdout).hookSpecificOutput.additionalContext;
  assert.doesNotMatch(ctx(), /loaded twice/);
  writeFileSync(join(d, 'CLAUDE.md'), '# x\n\n<!-- getpbiwright:start -->\nrules\n<!-- getpbiwright:end -->\n');
  assert.match(ctx(), /rules are loaded twice.*run pbi update/);
});

test('statusline counts facts since session start', () => {
  const d = ws();
  addFact(d, { type: 'rule', subject: 'old', body: 'b', source: 't' });
  addFact(d, { type: 'rule', subject: 'new', body: 'b', source: 't' });
  const old = new Date(Date.now() - 3600_000);
  const f = listFacts(d).find((x) => x.meta.subject === 'old').file;
  utimesSync(join(d, 'kb', 'facts', f), old, old);
  startSession(d, 'a', Date.now() - 60_000);
  const r = run('statusline', { session_id: 'a', cwd: tmpdir(), workspace: { current_dir: d } });
  assert.equal(r.stdout.trim(), 'pbi full · KB 2 · +1 this session · REQ 0 open');
  assert.equal(run('statusline', { session_id: 'zz', cwd: d }).stdout.trim(), 'pbi full · KB 2 · +0 this session · REQ 0 open');
});

test('state: corrupt file reset to .corrupt, sessions work again, sessions capped at 20', () => {
  const d = ws();
  const p = join(d, '.getpbiwright', 'state.json');
  setLevel(d, 'lite');
  for (const bad of ['{not json', '', '[]']) {
    writeFileSync(p, bad);
    assert.equal(getLevel(d), 'full'); // falls back to the workspace default
    assert.equal(readFileSync(`${p}.corrupt`, 'utf8'), bad);
    assert.equal(existsSync(p), false);
    assert.equal(startSession(d, 'x', 1), true);
    assert.ok(getSession(d, 'x'));
    rmSync(p);
  }
  setLevel(d, 'lite');
  assert.equal(getLevel(d), 'lite');
  assert.equal(startSession(d, 'x', 1), true);
  assert.equal(getLevel(d), 'lite');
  markNudged(d, 'x');
  assert.equal(getLevel(d), 'lite');
  for (let i = 0; i < 25; i++) startSession(d, `s${i}`, 1000 + i);
  assert.equal(getSession(d, 's0'), undefined);
  assert.equal(getSession(d, 's4'), undefined);
  assert.equal(getSession(d, 's5').startedMs, 1005);
  assert.equal(getSession(d, 's24').nudged, false);
});

test('session-start resets a corrupt state.json, records the session, prints normal output', () => {
  const d = ws(); setLevel(d, 'lite');
  writeFileSync(join(d, '.getpbiwright', 'state.json'), '{corrupt');
  const r = run('session-start', { cwd: d, session_id: 'k' });
  assert.equal(r.status, 0); assert.equal(r.stderr, '');
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /Level: full\./);
  assert.equal(readFileSync(join(d, '.getpbiwright', 'state.json.corrupt'), 'utf8'), '{corrupt');
  assert.ok(getSession(d, 'k').startedMs > 0);
});

test('pbi mode', async () => {
  const d = ws();
  const go = async (a) => { let out = '', err = ''; const code = await main(['mode', ...a], { cwd: d, out: (s) => (out += s), err: (s) => (err += s) }); return { code, out, err }; };
  assert.deepEqual(await go([]), { code: 0, out: 'full\n', err: '' });
  assert.deepEqual(await go(['strict']), { code: 0, out: 'level: strict\n', err: '' });
  assert.equal(getLevel(d), 'strict');
  const bad = await go(['bogus']);
  assert.equal(bad.code, 2); assert.match(bad.err, /usage/i);
  const outside = await main(['mode'], { cwd: mkdtempSync(join(tmpdir(), 'pbi-bare-')), out() {}, err() {} });
  assert.equal(outside, 1);
});

test('startSession keeps existing entry (compact/resume)', () => {
  const d = ws();
  startSession(d, 'a', 1000); markNudged(d, 'a'); startSession(d, 'a', 9000);
  assert.deepEqual(getSession(d, 'a'), { startedMs: 1000, nudged: true });
});

test('markNudged caps sessions at 20', () => {
  const d = ws();
  for (let i = 0; i < 20; i++) startSession(d, `s${i}`, 1000 + i);
  markNudged(d, 'new');
  assert.equal(getSession(d, 's0'), undefined);
  assert.equal(getSession(d, 'new').nudged, true);
});

test('state never persists a derived level', () => {
  const d = ws();
  const p = join(d, 'pbi-workspace.json');
  const set = (level) => writeFileSync(p, JSON.stringify({ name: 'T', level }));
  set('lite'); startSession(d, 'a', 1); set('strict');
  assert.equal(getLevel(d), 'strict');
});

test('concurrent state writes keep the level and leave no tmp files', async () => {
  const d = ws(); setLevel(d, 'strict');
  await Promise.all(Array.from({ length: 8 }, (_, i) => new Promise((res) => {
    const c = spawn(process.execPath, [hook('session-start')]);
    c.on('close', res); c.stdin.end(JSON.stringify({ cwd: d, session_id: `c${i}` }));
  })));
  assert.equal(getLevel(d), 'strict');
  for (let i = 0; i < 8; i++) assert.ok(getSession(d, `c${i}`), `session c${i} was lost`);
  assert.deepEqual(readdirSync(join(d, '.getpbiwright')).filter((f) => f.endsWith('.tmp')), []);
});

test('recallLines caps long lines, keeps pointer', () => {
  const d = ws();
  addFact(d, { type: 'rule', subject: 'Longy', body: 'x'.repeat(500), source: 't' });
  const [l] = recallLines(d, 'Longy');
  assert.ok(l.length <= 200); assert.match(l, /…\ \(facts\/[^)]+\)$/);
});

test('non-object input or missing cwd: silent even inside a workspace', () => {
  const d = ws();
  for (const n of NAMES) for (const input of ['[]', '42', '"x"', 'null', '{}', '{"cwd":5}']) {
    const r = spawnSync(process.execPath, [hook(n)], { input, encoding: 'utf8', cwd: d });
    assert.equal(r.status, 0); assert.equal(r.stdout, '', `${n} ${input}`);
  }
});

test('stop counts uppercase .TMDL; pbi mode is case-insensitive', async () => {
  const d = ws();
  const t = transcript(d, 'u.jsonl', [{ type: 'tool_use', name: 'Edit', input: { file_path: 'X/Sales.TMDL' } }]);
  assert.equal(JSON.parse(run('stop', { cwd: d, session_id: 'u', transcript_path: t }).stdout).decision, 'block');
  let out = '';
  assert.equal(await main(['mode', 'LITE'], { cwd: d, out: (s) => (out += s), err() {} }), 0);
  assert.equal(out, 'level: lite\n');
});
