// The live board: a small server on this machine only, so the page can save requirements into the workspace.
// Every write goes through the same functions as `pbi req` (IDs, lock, credential check, audit log).
import { createServer, request } from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardData, renderBoard } from './board.js';
import { auditProject } from './audit.js';
import { readJson, writeAtomic, sleep } from './fsutil.js';
import { applyImport, IMPORT_EXT } from './req-import.js';
import { addRelease } from './release.js';
import {
  addEvidence, addReq, approveReq, assertNoSecret, changeReq, hasSecret, linkReq, listProjects, projectDir, reqDir, setHold, setStatus, updateImpact, TRACE,
} from './req.js';
import { VERSION } from './version.js';

const HOST = '127.0.0.1';
const IDLE_MS = 30 * 60 * 1000;
const MAX_BODY = 256 * 1024;
const MAX_FILE = 5 * 1024 * 1024;
const infoFile = (root) => join(root, '.getpbiwright', 'board-server.json');

class BadRequest extends Error {}
const text = (b, k, max = 20000) => {
  const v = b[k];
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string') throw new BadRequest(`${k} must be text`);
  if (v.length > max) throw new BadRequest(`${k} is too long (at most ${max} characters)`);
  return v;
};
const line = (b, k) => text(b, k, 500)?.replace(/\s+/g, ' ').trim() || undefined;
const need = (v, what) => { if (!v) throw new BadRequest(`${what} is required`); return v; };

// Saves one dropped file into the project's inbox/. The name is reduced to a plain file name, never a path.
function saveInbox(root, project, b) {
  const name = basename(need(line(b, 'name'), 'file name').replace(/\\/g, '/')).replace(/[^\p{L}\p{N} ._()-]+/gu, '_').replace(/^\.+/, '');
  const ext = extname(name).toLowerCase();
  if (!IMPORT_EXT.includes(ext)) throw new BadRequest(`cannot import ${ext || 'a file without an extension'} (use ${IMPORT_EXT.join(', ')})`);
  if (typeof b.data !== 'string') throw new BadRequest('the file is empty');
  const buf = Buffer.from(b.data, 'base64');
  if (!buf.length) throw new BadRequest('the file is empty');
  if (buf.length > MAX_FILE) throw new BadRequest('the file is larger than 5 MB');
  if (ext !== '.xlsx' && hasSecret(buf.toString('utf8'))) throw new BadRequest('the file looks like it contains a credential; remove it first');
  const dir = join(reqDir(root, project), 'inbox');
  mkdirSync(dir, { recursive: true });
  const stem = basename(name, extname(name));
  for (let n = 1; ; n++) {
    const file = `${stem}${n > 1 ? `-${n}` : ''}${ext}`;
    try { writeFileSync(join(dir, file), buf, { flag: 'wx' }); return { message: `${file} is in the inbox`, file }; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}

// What the page may do. Each returns { message } for the person; nothing here takes a path.
const ACTIONS = {
  add(root, project, b) {
    const set = Object.fromEntries(['priority', 'objects'].map((k) => [k, line(b, k)]).filter(([, v]) => v));
    const r = addReq(root, {
      project, title: need(line(b, 'title'), 'a title'), original: need(text(b, 'original')?.trim(), 'a description'), acceptance: text(b, 'acceptance'),
      kind: line(b, 'kind'), external_ref: line(b, 'external_ref'), set, source: 'board', actor: 'user',
    });
    return { message: `${r.id} saved`, id: r.id };
  },
  change(root, project, b) {
    const set = Object.fromEntries(['title', 'priority', 'objects', 'kind'].filter((k) => typeof b[k] === 'string').map((k) => [k, line(b, k) ?? '']));
    const r = changeReq(root, { project, id: b.id, reason: need(line(b, 'reason'), 'a reason'), set,
      ...(typeof b.original === 'string' ? { original: need(text(b, 'original')?.trim(), 'a description') } : {}),
      ...(typeof b.acceptance === 'string' ? { acceptance: text(b, 'acceptance') ?? '' } : {}), source: 'board', actor: 'user' });
    return { message: `${r.id} changed to v${r.version}`, id: r.id };
  },
  status(root, project, b) {
    const r = setStatus(root, { project, id: b.id, status: line(b, 'status'), evidence: line(b, 'evidence'), reason: line(b, 'reason'), source: 'board', actor: 'user' });
    return { message: `${r.id} is now ${{ Completed: 'done', Deprecated: 'dropped' }[r.new] ?? r.new}`, id: r.id };
  },
  approve(root, project, b) {
    const r = approveReq(root, { project, id: b.id, evidence: need(line(b, 'evidence'), 'who said yes, and when'), source: 'board', actor: 'user' });
    return { message: `${r.id} approved`, id: r.id };
  },
  hold(root, project, b) {
    const r = setHold(root, { project, id: b.id, hold: line(b, 'hold') ?? 'none', reason: line(b, 'reason'), source: 'board', actor: 'user' });
    return { message: r.new ? `${r.id} is ${r.new}` : `${r.id} is no longer on hold`, id: r.id };
  },
  link(root, project, b) {
    const type = line(b, 'type');
    if (type === 'evidence') {
      const r = addEvidence(root, { project, id: b.id, evidence: need(line(b, 'value'), 'what proves it'), source: 'board', actor: 'user' });
      return { message: `${r.id}: proof added`, id: r.id };
    }
    if (!TRACE.includes(type)) throw new BadRequest(`link type must be one of evidence, ${TRACE.join(', ')}`);
    const r = linkReq(root, { project, id: b.id, links: { [type]: need(line(b, 'value'), 'a link or reference') }, source: 'board', actor: 'user' });
    return { message: `${r.id}: ${type} added`, id: r.id };
  },
  decide(root, project, b) {
    const r = updateImpact(root, { project, impact: b.impact, decision: need(line(b, 'decision'), 'a decision'), source: 'board', actor: 'user' });
    return { message: `${r.id}: decision saved`, id: r.id };
  },
  // Writes down a publish that someone did. Nothing here publishes.
  release(root, project, b) {
    const method = line(b, 'method') ?? 'desktop';
    if (!['desktop', 'pipeline'].includes(method)) throw new BadRequest('choose how it was published');
    if (!Array.isArray(b.reports) || !b.reports.length || b.reports.length > 100 || b.reports.some((r) => typeof r !== 'string' || !r.trim() || r.length > 500)) throw new BadRequest('choose a report');
    const r = addRelease(root, { project, stage: need(line(b, 'stage'), 'a stage'), reports: b.reports, method, result: line(b, 'result'), note: line(b, 'note'), source: 'board', session: '', actor: 'user' });
    return { message: r.result === 'failed' ? `${r.id}: failed publish to ${r.stage} written down` : `${r.id}: ${r.reports.join(', ')} to ${r.stage}, with ${r.reqs.length} finished ${r.reqs.length === 1 ? 'change' : 'changes'}`, id: r.id };
  },
  inbox: saveInbox,
  import(root, project) {
    const { results } = applyImport(root, { project, actor: 'user' });
    return { message: results.length ? results.join('\n') : 'The inbox is empty' };
  },
};

// A cheap mark of what the board shows: changes when any file behind it does.
export function revision(root) {
  const parts = [];
  const add = (p) => { try { const s = statSync(p); parts.push(`${Math.round(s.mtimeMs)}:${s.size}`); } catch { parts.push('-'); } };
  const dir = (p) => { add(p); try { for (const e of readdirSync(p, { withFileTypes: true })) if (e.isFile() && e.name !== '.audit.lock') add(join(p, e.name)); } catch { /* none yet */ } };
  for (const p of listProjects(root)) {
    const r = reqDir(root, p);
    // Files, not the folder's own time: the lock file comes and goes without changing anything.
    try { for (const e of readdirSync(r, { withFileTypes: true })) if (e.isFile() && e.name !== '.audit.lock') { parts.push(e.name); add(join(r, e.name)); } } catch { /* none yet */ }
    dir(join(r, 'impact'));
    dir(join(r, 'inbox'));
    add(join(projectDir(root, p), 'NOTES.md'));
    add(join(projectDir(root, p), 'publish.json'));
    dir(join(projectDir(root, p), 'releases'));
    add(join(projectDir(root, p), 'report'));
    parts.push(p);
  }
  add(join(root, '.getpbiwright', 'ledger.csv'));
  add(join(root, '.getpbiwright', 'state.json'));
  dir(join(root, 'kb', 'facts'));
  return parts.join('|');
}

function modelHealth(root) {
  const r = auditProject(root);
  return { models: r.models, unusedChecked: r.unusedChecked, findings: r.findings.slice(0, 200), total: r.findings.length, errors: r.findings.filter((f) => f.severity === 'error').length };
}

function readBody(req, max) {
  return new Promise((done, fail) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { chunks.length = 0; fail(new BadRequest('too large')); return; } // the rest is read and dropped, so the browser gets the answer
      chunks.push(c);
    });
    req.on('end', () => done(Buffer.concat(chunks).toString('utf8')));
    req.on('error', fail);
  });
}

const same = (a, b) => { const [x, y] = [a, b].map((v) => Buffer.from(String(v ?? ''))); return x.length === y.length && timingSafeEqual(x, y); };

// Starts the server. Resolves { url, port, token, server, closed }: url signs the browser in, closed settles on stop.
export async function startBoardServer(root, { port = 0, idleMs = IDLE_MS } = {}) {
  root = resolve(root);
  const token = randomBytes(24).toString('base64url');
  let timer, bound, stop;
  const closed = new Promise((r) => { stop = r; });
  const shutdown = () => {
    clearTimeout(timer);
    // Remove the note only if it is still ours: a newer server may have replaced it.
    try { if (readJson(infoFile(root))?.token === token) rmSync(infoFile(root), { force: true }); } catch { /* leave it */ }
    server.close(() => stop());
    server.closeAllConnections();
  };
  const alive = () => { clearTimeout(timer); timer = setTimeout(shutdown, idleMs); };

  const send = (res, code, body, headers = {}) => {
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Resource-Policy': 'same-origin', ...headers,
    });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };

  const handle = async (req, res) => {
    // Host check: a web page that points its own domain name at 127.0.0.1 is refused.
    const hosts = [`${HOST}:${bound}`, `localhost:${bound}`];
    if (!hosts.includes(req.headers.host)) return send(res, 403, { error: 'wrong host' });
    const origin = req.headers.origin;
    if (origin !== undefined && !hosts.some((h) => origin === `http://${h}`)) return send(res, 403, { error: 'wrong origin' });
    const url = new URL(req.url, `http://${HOST}`);
    const cookie = `pbi_board_${bound}`;

    if (req.method === 'GET' && url.pathname === '/') {
      const given = url.searchParams.get('t');
      const kept = (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${cookie}=`))?.slice(cookie.length + 1);
      if (given && same(given, token)) {
        alive();
        // Sign in once, then drop the token from the address bar and the history.
        return send(res, 302, '', { Location: '/', 'Set-Cookie': `${cookie}=${token}; HttpOnly; SameSite=Strict; Path=/` });
      }
      if (!same(kept, token)) return send(res, 403, 'This board link has expired. Run: pbi board --open', { 'Content-Type': 'text/plain; charset=utf-8' });
      alive();
      const nonce = randomBytes(16).toString('base64');
      const data = { ...boardData(root), live: { token, revision: revision(root) } };
      return send(res, 200, renderBoard(data, nonce), {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
      });
    }
    if (!url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not found' });
    if (!same(req.headers['x-pbi-token'], token)) return send(res, 401, { error: 'wrong token' });
    alive();

    if (req.method === 'GET') {
      if (url.pathname === '/api/ping') return send(res, 200, { root, version: VERSION, pid: process.pid });
      if (url.pathname === '/api/health') return send(res, 200, modelHealth(root));
      if (url.pathname === '/api/data') {
        const rev = revision(root);
        if (url.searchParams.get('since') === rev) return send(res, 200, { revision: rev, same: true });
        return send(res, 200, { revision: rev, data: boardData(root) });
      }
      return send(res, 404, { error: 'not found' });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'not allowed' });
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return send(res, 415, { error: 'send JSON' });
    if (url.pathname === '/api/stop') { send(res, 200, { ok: true }); setImmediate(shutdown); return undefined; }
    const name = url.pathname.slice('/api/'.length);
    if (!Object.hasOwn(ACTIONS, name)) return send(res, 404, { error: 'not found' });
    let body;
    try { body = JSON.parse(await readBody(req, name === 'inbox' ? MAX_FILE * 1.4 : MAX_BODY)); } catch (e) {
      return send(res, e instanceof BadRequest ? 413 : 400, { error: e instanceof BadRequest ? e.message : 'not valid JSON' });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'not valid JSON' });
    // The project must be one that exists by exactly this name, so it can never act as a path.
    if (typeof body.project !== 'string' || !listProjects(root).includes(body.project)) return send(res, 400, { error: 'choose a project' });
    try {
      for (const v of Object.values(body)) if (typeof v === 'string' && v !== body.data) assertNoSecret(v, 'the text');
      return send(res, 200, { ok: true, ...ACTIONS[name](root, body.project, body) });
    } catch (e) { return send(res, 400, { error: e.message }); }
  };

  const server = createServer((req, res) => {
    handle(req, res).catch((e) => { if (!res.headersSent) send(res, 500, { error: e.message }); else res.destroy(); });
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(port, HOST, ok); });
  bound = server.address().port;
  alive();
  writeAtomic(infoFile(root), JSON.stringify({ port: bound, token, pid: process.pid, version: VERSION }, null, 2) + '\n');
  try { chmodSync(infoFile(root), 0o600); } catch { /* Windows: the folder's own permissions apply */ }
  return { url: `http://${HOST}:${bound}/?t=${token}`, port: bound, token, server, closed, stop: () => { shutdown(); return closed; } };
}

const call = (info, path, method = 'GET') => new Promise((done) => {
  const req = request({ host: HOST, port: info.port, path, method, timeout: 1500, headers: { 'X-Pbi-Token': info.token, 'Content-Type': 'application/json' } }, (res) => {
    let s = '';
    res.on('data', (c) => { s += c; });
    res.on('end', () => { try { done(res.statusCode === 200 ? JSON.parse(s) : null); } catch { done(null); } });
  });
  req.on('timeout', () => req.destroy());
  req.on('error', () => done(null));
  req.end();
});

// The running server's sign-in URL for this workspace, or null. One from an older version is stopped.
export async function runningBoard(root) {
  root = resolve(root);
  let info;
  try { info = existsSync(infoFile(root)) ? readJson(infoFile(root)) : null; } catch { info = null; }
  if (!Number.isInteger(info?.port) || typeof info.token !== 'string') return null;
  const ping = await call(info, '/api/ping');
  if (!ping || resolve(ping.root) !== root) return null;
  if (ping.version !== VERSION) { await call(info, '/api/stop', 'POST'); return null; }
  return `http://${HOST}:${info.port}/?t=${info.token}`;
}

// Reuses the running server or starts one that outlives this command. Null when none could be started.
export async function ensureBoard(root, { waitMs = 6000 } = {}) {
  const running = await runningBoard(root);
  if (running) return running;
  // The server's own folder is the home folder: on Windows a process blocks renaming the folder it runs in.
  try {
    const p = spawn(process.execPath, [fileURLToPath(new URL('../pbi.js', import.meta.url)), 'board', '--serve', '--root', resolve(root)],
      { cwd: homedir(), detached: true, stdio: 'ignore', windowsHide: true });
    p.on('error', () => {});
    p.unref();
  } catch { return null; }
  for (const end = Date.now() + waitMs; Date.now() < end;) {
    sleep(100);
    const url = await runningBoard(root);
    if (url) return url;
  }
  return null;
}
