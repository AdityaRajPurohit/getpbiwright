import { existsSync, readdirSync, statSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmdirSync } from 'node:fs';
import { join, dirname, relative, resolve, extname } from 'node:path';
import { PROJECTS_ALIASES, PROJECT_DIR_ALIASES, KB_AREAS, KB_FILES, REWRITE_EXT, MANUAL_EXT, JOURNAL_DIR, isSkippedDir } from './layout.js';

const norm = (p) => p.replaceAll('\\', '/');
const fold = (p) => norm(p).toLowerCase();
const entries = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = join(dir, e.name);
  if (e.isDirectory() && !isSkippedDir(e.name, { forOrganize: true })) return entries(p, base);
  return [{ path: p, rel: norm(relative(base, p)), dir: e.isDirectory() }];
});
const empty = (p) => existsSync(p) && statSync(p).isDirectory() && readdirSync(p).length === 0;
const folders = (dir) => existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()) : [];
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pathPattern = (p) => escapeRe(p).replaceAll('/', '[\\\\/]');

function mapPath(path, moves) {
  let out = norm(path);
  for (const m of moves) if (out === m.from || out.startsWith(m.from + '/')) out = m.to + out.slice(m.from.length);
  return out;
}

// Replaces path mentions of `from` with `to`; returns the new text and how many mentions changed.
function replaceMentions(text, from, to) {
  const pathOnly = !from.includes('/');
  const suffix = pathOnly ? '(?=[\\\\/])' : '(?=$|[^A-Za-z0-9_.-])';
  const re = new RegExp(`(^|[^A-Za-z0-9_.-])(${pathPattern(from)})${suffix}`, 'gi');
  let count = 0;
  const out = text.replace(re, (match, before, hit, offset) => {
    if (isAbsoluteAt(text, offset + before.length)) return match;
    const next = before + (hit.includes('\\') ? to.replaceAll('/', '\\') : to);
    if (next !== match) count++;
    return next;
  });
  return { text: out, count };
}

// A relative form is worth rewriting only if it names a real path segment and actually changes.
const usefulRelative = (from, to, full) => from && from !== to && from !== full && !/^(\.\.?\/)*\.\.?$/.test(from);

// Rewrites every move's mentions in text, for a file that ends up at postPath (workspace-relative, '/').
// planOrganize and applyOrganize both call this, so the plan's counts match what apply writes.
function rewriteText(text, postPath, moves) {
  const dir = dirname(postPath);
  let count = 0;
  for (const m of moves) {
    const pairs = [[m.from, m.to]];
    const relFrom = norm(relative(dir, m.from));
    const relTo = norm(relative(dir, m.to));
    if (usefulRelative(relFrom, relTo, m.from)) pairs.push([relFrom, relTo]);
    for (const [a, b] of pairs) {
      const r = replaceMentions(text, a, b);
      text = r.text;
      count += r.count;
    }
  }
  return { text, count };
}

function isAbsoluteAt(text, offset) {
  const line = text.slice(text.lastIndexOf('\n', offset) + 1, offset);
  return /(?:^|\s)(?:[A-Za-z]:[\\/]|\/)/.test(line);
}

function absoluteMentions(text, from) {
  const re = new RegExp(`(?:[A-Za-z]:[\\\\/]|/)[^\\r\\n\\s"'<>]*${pathPattern(from)}`, 'gi');
  return re.test(text);
}

export function planOrganize(root, { exec = () => null } = {}) {
  root = resolve(root);
  const moves = [], rewrites = [], manual = [], skipped = [], warnings = [];
  let worktrees = [];
  try { worktrees = String(exec(['git', '-C', root, 'worktree', 'list', '--porcelain']) ?? '').split(/\r?\n/).filter((x) => x.startsWith('worktree ')).map((x) => resolve(x.slice(9))); } catch {}
  const add = (from, to) => {
    const a = norm(relative(root, from)), b = norm(relative(root, to));
    const caseOnly = fold(a) === fold(b) && a !== b;
    if (moves.some((m) => fold(m.to) === fold(b))) { skipped.push({ from: a, to: b, reason: 'another folder already moves there' }); return false; }
    if (!caseOnly && existsSync(to) && !empty(to)) { skipped.push({ from: a, to: b, reason: 'target exists and is non-empty' }); return false; }
    if (worktrees.some((w) => fold(w).startsWith(fold(from) + '/'))) { skipped.push({ from: a, reason: 'contains registered git worktree' }); return false; }
    moves.push({ from: a, to: b, ...(caseOnly ? { via: `${a}.organize-tmp` } : {}) });
    return true;
  };
  const projectRoots = folders(root).filter((e) => PROJECTS_ALIASES.includes(e.name.toLowerCase()));
  // Where each projects root sits after its own move: 'projects' if it moves (or already is), else its own name.
  const settled = new Map();
  for (const e of projectRoots) settled.set(e.name, e.name === 'projects' || add(join(root, e.name), join(root, 'projects')) ? 'projects' : e.name);
  for (const top of projectRoots) for (const proj of folders(join(root, top.name))) {
    const pd = join(root, top.name, proj.name);
    const home = join(root, settled.get(top.name), proj.name);
    for (const child of folders(pd)) {
      if (isSkippedDir(child.name, { forOrganize: true })) continue;
      const content = entries(join(pd, child.name));
      const model = content.some((x) => x.dir && x.path.toLowerCase().endsWith('.semanticmodel'));
      const report = content.some((x) => x.dir && x.path.toLowerCase().endsWith('.report'));
      const alias = Object.entries(PROJECT_DIR_ALIASES).find(([, xs]) => xs.includes(child.name.toLowerCase()))?.[0];
      const target = model || alias === 'model' ? 'model' : report || alias === 'report' ? 'report' : alias;
      if (target && child.name !== target) add(join(home, child.name), join(home, target));
      if (model && report) warnings.push({ path: norm(relative(root, join(pd, child.name))), reason: 'contains both model and report; byPath bindings may break' });
    }
  }
  const kb = join(root, 'kb');
  for (const e of folders(kb)) {
    if (KB_AREAS.includes(e.name.toLowerCase())) continue;
    const p = join(kb, e.name), schema = join(p, 'schema');
    if (existsSync(schema)) add(schema, join(kb, 'schema', e.name));
    add(p, join(kb, 'library', e.name));
  }
  if (existsSync(kb)) for (const e of readdirSync(kb, { withFileTypes: true })) if (e.isFile() && !KB_FILES.includes(e.name)) add(join(kb, e.name), join(kb, 'library', e.name));
  const files = entries(root).filter((x) => !x.dir && [...REWRITE_EXT, ...MANUAL_EXT].includes(extname(x.path).toLowerCase()));
  const postPath = (p) => mapPath(norm(relative(root, p)), moves);
  for (const f of files) {
    const body = readFileSync(f.path, 'utf8').replace(/^\uFEFF/, '');
    if (moves.some((m) => absoluteMentions(body, m.from))) warnings.push({ path: f.rel, reason: 'absolute path mention' });
    const { count } = rewriteText(body, postPath(f.path), moves);
    if (!count) continue;
    if (MANUAL_EXT.includes(extname(f.path).toLowerCase())) manual.push(postPath(f.path));
    else rewrites.push({ path: postPath(f.path), count });
  }
  return { moves, rewrites, manual, skipped, warnings };
}

function originalPath(path, moves) { return mapPath(path, [...moves].reverse().map((m) => ({ from: m.to, to: m.from }))); }
function recordRewrite(root, rewrite, moves) {
  const original = originalPath(rewrite.path, moves);
  return { path: rewrite.path, originalPath: original, data: readFileSync(join(root, original)).toString('base64') };
}

export function applyOrganize(root, plan, { exec = () => null } = {}) {
  root = resolve(root);
  const journal = join(root, JOURNAL_DIR, `organize-${Date.now()}.json`);
  mkdirSync(dirname(journal), { recursive: true });
  const record = { moves: plan.moves.map((m) => ({ ...m, tracked: isTracked(root, m.from, exec) })), rewrites: plan.rewrites.map((r) => recordRewrite(root, r, plan.moves)) };
  writeFileSync(journal, JSON.stringify(record, null, 2) + '\n');
  for (const m of record.moves) {
    mkdirSync(dirname(join(root, m.to)), { recursive: true });
    movePath(root, m.from, m.to, m.tracked, exec, m.via);
  }
  for (const r of plan.rewrites) {
    const p = join(root, r.path), text = readFileSync(p, 'utf8'), bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
    const { text: rewritten } = rewriteText(text.replace(/^\uFEFF/, ''), r.path, plan.moves);
    writeFileSync(p, bom + rewritten);
  }
  return journal;
}

function isTracked(root, path, exec) { try { return !!exec(['git', '-C', root, 'ls-files', '--error-unmatch', path]); } catch { return false; } }
function movePath(root, from, to, tracked, exec, via) {
  // An empty target folder was allowed by the plan; remove it so the rename (and git mv) cannot fail on Windows.
  const target = join(root, to);
  if (!via && empty(target)) rmdirSync(target);
  const move = (a, b) => tracked ? exec(['git', '-C', root, 'mv', a, b]) : renameSync(join(root, a), join(root, b));
  if (via) { move(from, via); move(via, to); } else move(from, to);
}

export function undoOrganize(root, journalPath, { exec = () => null } = {}) {
  root = resolve(root);
  const journal = JSON.parse(readFileSync(resolve(root, journalPath), 'utf8'));
  for (const m of [...journal.moves].reverse()) if (existsSync(join(root, m.to))) {
    mkdirSync(dirname(join(root, m.from)), { recursive: true });
    movePath(root, m.to, m.from, m.tracked, exec, m.via && `${m.to}.organize-tmp`);
  }
  for (const r of journal.rewrites) { const path = join(root, r.originalPath); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, Buffer.from(r.data, 'base64')); }
}

// One-line nudge for init, install and doctor; '' when nothing would move. Never throws.
export function organizeHint(root) {
  try {
    const n = planOrganize(root).moves.length;
    return n ? `${n} item${n === 1 ? '' : 's'} can be organized into the getpbiwright layout: run pbi organize` : '';
  } catch {
    return '';
  }
}
