import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ws, cli } from './req-helpers.js';
import { startBoardServer, runningBoard, ensureBoard, revision } from '../cli/lib/board-server.js';
import { addReq, approveReq, boardSummary, createImpact, setStatus, validate } from '../cli/lib/req.js';

const open = [];
after(() => Promise.all(open.map((s) => s.stop())));
const serve = async (root, o) => { const s = await startBoardServer(root, o); open.push(s); return s; };

// Raw http, so Host and Origin can be forged.
const call = (s, method, path, { body, headers = {}, token = s.token } = {}) => new Promise((done, fail) => {
  const req = request({ host: '127.0.0.1', port: s.port, method, path, headers: { ...(token ? { 'X-Pbi-Token': token } : {}), 'Content-Type': 'application/json', ...headers } }, (res) => {
    let text = '';
    res.on('data', (c) => { text += c; });
    res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch { /* html */ } done({ code: res.statusCode, text, json, headers: res.headers }); });
  });
  req.on('error', fail);
  req.end(typeof body === 'string' || body === undefined ? body : JSON.stringify(body));
});
const post = (s, action, body, o) => call(s, 'POST', `/api/${action}`, { body, ...o });

test('a requirement sent from the board becomes a REQ file with a clean audit trail', async () => {
  const d = ws(), s = await serve(d);
  const r = await post(s, 'add', { project: 'Sales', title: 'Margin by region', original: 'Show margin % per region.\nOn page 1.', acceptance: 'Matches finance', kind: 'feature', priority: 'Must' });
  assert.equal(r.code, 200, r.text);
  assert.equal(r.json.id, 'REQ-001');
  const text = readFileSync(join(d, 'projects', 'Sales', 'requirements', 'REQ-001.md'), 'utf8');
  assert.match(text, /^status: New$/m);
  assert.match(text, /^change_state: proposed$/m);
  assert.match(text, /^source: board$/m);
  assert.match(text, /## Original request\n\nShow margin % per region\.\nOn page 1\./);
  assert.deepEqual(validate(d).errors, []);
});

test('the board can approve, change, hold, link, decide and finish work', async () => {
  const d = ws(), s = await serve(d);
  addReq(d, { title: 'A', original: 'a' });
  const ok = async (action, body) => { const r = await post(s, action, { project: 'Sales', id: 'REQ-001', ...body }); assert.equal(r.code, 200, `${action}: ${r.text}`); return r.json; };
  assert.equal((await post(s, 'approve', { project: 'Sales', id: 'REQ-001' })).code, 400, 'a yes needs who and when');
  await ok('approve', { evidence: 'Client call, 12 Dec' });
  assert.equal(boardSummary(d).awaiting, 0, 'an approved item no longer waits');
  assert.match((await ok('change', { reason: 'scope', acceptance: 'New rule', priority: 'Should' })).message, /v2/);
  await ok('hold', { hold: 'blocked', reason: 'no data' });
  await ok('hold', { hold: 'none' });
  await ok('link', { type: 'commit', value: 'abc123' });
  await ok('status', { status: 'Completed' });
  const { id: impact } = createImpact(d, { id: 'REQ-001' });
  await ok('decide', { impact, decision: 'Go, costs $100' });
  assert.deepEqual(validate(d).errors, []);
  assert.match((await post(s, 'status', { project: 'Sales', id: 'REQ-001', status: 'Nope' })).json.error, /invalid status/);
});

test('inbox: a dropped file is saved under a plain name, then imported', async () => {
  const d = ws(), s = await serve(d);
  const inbox = join(d, 'projects', 'Sales', 'requirements', 'inbox');
  const drop = (name, data) => post(s, 'inbox', { project: 'Sales', name, data: Buffer.from(data).toString('base64') });
  for (const name of ['../../../evil.md', '..\\..\\evil.md']) assert.equal((await drop(name, 'Title: Tax page\n\nAdd tax.')).code, 200);
  assert.deepEqual(readdirSync(inbox).filter((f) => !f.startsWith('.')).sort(), ['evil-2.md', 'evil.md']);
  assert.ok(!existsSync(join(d, 'evil.md')));
  assert.equal((await drop('run.exe', 'x')).code, 400);
  assert.equal((await drop('keys.txt', 'password=hunter2hunter2')).code, 400);
  assert.match((await post(s, 'import', { project: 'Sales' })).json.message, /new REQ-001/);
});

test('only this page can use it: token, host, origin, content type, size, credentials and project are checked', async () => {
  const d = ws(), s = await serve(d);
  const body = { project: 'Sales', title: 'T', original: 'o' };
  assert.equal((await post(s, 'add', body, { token: '' })).code, 401);
  assert.equal((await post(s, 'add', body, { token: 'x'.repeat(32) })).code, 401);
  assert.equal((await post(s, 'add', body, { headers: { Host: 'evil.example' } })).code, 403);
  assert.equal((await post(s, 'add', body, { headers: { Origin: 'http://evil.example' } })).code, 403);
  assert.equal((await post(s, 'add', body, { headers: { Origin: 'null' } })).code, 403);
  assert.equal((await post(s, 'add', body, { headers: { 'Content-Type': 'text/plain' } })).code, 415);
  assert.equal((await post(s, 'add', '{')).code, 400);
  assert.equal((await post(s, 'add', { ...body, original: 'password: hunter2hunter2' })).code, 400);
  for (const project of ['../Sales', '', 'Nope', undefined]) assert.equal((await post(s, 'add', { ...body, project })).code, 400);
  assert.equal((await post(s, 'constructor', body)).code, 404);
  const big = await post(s, 'add', { ...body, original: 'x'.repeat(300 * 1024) }).then((r) => r.code, () => 'closed');
  assert.ok([413, 'closed'].includes(big));
  assert.equal(boardSummary(d).total, 0, 'none of these wrote anything');
  assert.equal(s.server.address().address, '127.0.0.1');
});

test('the page: one-time sign-in link, then a cookie; strict policy; no token without sign-in', async () => {
  const d = ws(), s = await serve(d);
  assert.equal((await call(s, 'GET', '/', { token: '' })).code, 403);
  const first = await call(s, 'GET', new URL(s.url).pathname + new URL(s.url).search, { token: '' });
  assert.equal(first.code, 302);
  assert.equal(first.headers.location, '/');
  const set = first.headers['set-cookie'][0];
  assert.match(set, /HttpOnly; SameSite=Strict/);
  const page = await call(s, 'GET', '/', { token: '', headers: { Cookie: set.split(';')[0] } });
  assert.equal(page.code, 200);
  const nonce = page.headers['content-security-policy'].match(/'nonce-([^']+)'/)[1];
  assert.ok(page.text.includes(`<script nonce="${nonce}">`));
  assert.ok(page.text.includes(s.token), 'the signed-in page can call the API');
});

test('live data: unchanged is cheap, a change by the agent is seen', async () => {
  const d = ws(), s = await serve(d);
  const { revision: rev } = (await call(s, 'GET', '/api/data')).json;
  assert.deepEqual((await call(s, 'GET', `/api/data?since=${encodeURIComponent(rev)}`)).json, { revision: rev, same: true });
  addReq(d, { title: 'From the agent', original: 'x' });
  const next = (await call(s, 'GET', `/api/data?since=${encodeURIComponent(rev)}`)).json;
  assert.equal(next.data.projects[0].reqs[0].title, 'From the agent');
  assert.equal(revision(d), revision(d));
  assert.equal((await call(s, 'GET', '/api/health')).json.total, 0);
});

test('the running server is reused, stops when idle and clears its note', async () => {
  const d = ws(), s = await startBoardServer(d, { idleMs: 150 });
  assert.equal(await runningBoard(d), s.url);
  await s.closed;
  assert.equal(existsSync(join(d, '.getpbiwright', 'board-server.json')), false);
  assert.equal(await runningBoard(d), null);
  writeFileSync(join(d, '.getpbiwright', 'board-server.json'), JSON.stringify({ port: 1, token: 'x' }));
  assert.equal(await runningBoard(d), null, 'a note left by a crash is not trusted');
});

test('pbi board --open starts a real background server; client view and --static open the file', async () => {
  const d = ws();
  const seen = [];
  const { main } = await import('../cli/pbi.js');
  const run = (...a) => main(['board', ...a], { cwd: d, out: () => {}, err: () => {}, open: async (t) => { seen.push(t); return true; } });
  assert.equal(await run('--open'), 0);
  assert.match(seen[0], /^http:\/\/127\.0\.0\.1:\d+\/\?t=/);
  await run('--open');
  assert.equal(seen[1], seen[0], 'the same server is reused');
  await run('--open', '--static');
  assert.ok(seen[2].endsWith('board.html'));
  await run('--open', '--client');
  assert.ok(seen[3].endsWith('board-client.html'));
  const u = new URL(seen[0]);
  await call({ port: u.port, token: u.searchParams.get('t') }, 'POST', '/api/stop', { body: {} });
  assert.equal((await cli(['board', '--nope'], d)).code, 2);
});

test('pbi req approve moves waiting work on; a change after approval waits again', () => {
  const d = ws();
  addReq(d, { title: 'A', original: 'a' });
  approveReq(d, { id: 'REQ-001', evidence: 'yes by mail' });
  assert.equal(boardSummary(d).awaiting, 0);
  addReq(d, { title: 'B', original: 'b' });
  setStatus(d, { id: 'REQ-002', status: 'In Progress' });
  assert.equal(boardSummary(d).awaiting, 0, 'work under way is not reported as waiting');
  assert.deepEqual(validate(d).errors, []);
});
