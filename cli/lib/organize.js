import { existsSync, readdirSync, statSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, relative, resolve, extname, basename, posix } from 'node:path';
import { escapeRe } from './fsutil.js';
import { PROJECTS_ALIASES, PROJECT_DIR_ALIASES, KB_AREAS, KB_FILES, REWRITE_EXT, SCRIPT_EXT, JOURNAL_DIR, isSkippedDir } from './layout.js';

const norm = (p) => p.replaceAll('\\', '/');
const fold = (p) => norm(p).toLowerCase();
const entries = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = join(dir, e.name);
  if (e.isDirectory() && !isSkippedDir(e.name, { forOrganize: true })) return entries(p, base);
  return [{ path: p, rel: norm(relative(base, p)), dir: e.isDirectory() }];
});
const empty = (p) => existsSync(p) && statSync(p).isDirectory() && readdirSync(p).length === 0;
// Sorted, so the plan is the same on every OS (Linux lists folders in no fixed order).
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
const folders = (dir) => existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).sort(byName) : [];
const hash = (buf) => createHash('sha256').update(buf).digest('hex');
const pathPattern = (p) => escapeRe(p).replaceAll('/', '(?:\\\\{1,2}|/)');

const hasPbip = (dir) => existsSync(dir) && readdirSync(dir).some((n) => n.toLowerCase().endsWith('.pbip'));
// A top-level folder of any name holds projects when its children carry .pbip files (in the child or one level
// down). Not when it looks like one project itself: a .pbip of its own, or a child named like a project part.
function holdsProjects(dir, name) {
  const lower = name.toLowerCase();
  if (lower === 'kb' || lower === JOURNAL_DIR.toLowerCase() || isSkippedDir(name, { forOrganize: true })) return false;
  if (hasPbip(dir)) return false;
  const kids = folders(dir);
  const partNames = Object.values(PROJECT_DIR_ALIASES).flat();
  if (kids.some((k) => partNames.includes(k.name.toLowerCase()) || /\.(report|semanticmodel|dataset)$/i.test(k.name))) return false;
  return kids.some((k) => hasPbip(join(dir, k.name)) || folders(join(dir, k.name)).some((g) => hasPbip(join(dir, k.name, g.name))));
}

// A top-level folder that is one project itself (a loose project): a .pbip of its own, a .Report or .SemanticModel
// child, or a child named like a project part (MasterDataset, Report, ...) that holds .pbip or .Report/.SemanticModel.
// Template and hub folders (kb, theme, _archive, projects and its aliases) are never loose projects.
const PBI_DIR_RE = /\.(report|semanticmodel|dataset)$/i;
function looksLikeProject(dir, name) {
  const lower = name.toLowerCase();
  const partNames = Object.values(PROJECT_DIR_ALIASES).flat();
  if (lower === 'kb' || lower === 'theme' || lower === JOURNAL_DIR.toLowerCase() || lower.startsWith('.') || PROJECTS_ALIASES.includes(lower)
    || partNames.includes(lower) || isSkippedDir(name, { forOrganize: true })) return false;
  if (hasPbip(dir)) return true;
  return folders(dir).some((k) => PBI_DIR_RE.test(k.name) || (partNames.includes(k.name.toLowerCase())
    && entries(join(dir, k.name)).some((x) => (x.dir ? PBI_DIR_RE.test(x.path) : x.path.toLowerCase().endsWith('.pbip')))));
}

function mapPath(path, moves) {
  let out = norm(path);
  for (const m of moves) if (out === m.from || out.startsWith(m.from + '/')) out = m.to + out.slice(m.from.length);
  return out;
}

// Replaces path mentions of `from` with `to`; returns the new text and how many mentions changed.
// A relative mention never follows a path separator: that would be the tail of a longer path.
function replaceMentions(text, from, to, { relative = false } = {}) {
  const pathOnly = !from.includes('/');
  const suffix = pathOnly ? '(?=[\\\\/])' : '(?=$|[^A-Za-z0-9_.-])';
  const prefix = relative ? '[^A-Za-z0-9_.$%\\\\/-]' : '[^A-Za-z0-9_.$%-]';
  const re = new RegExp(`(^|${prefix})(${pathPattern(from)})${suffix}`, 'gi');
  let count = 0;
  const out = text.replace(re, (match, before, hit, offset) => {
    if (isAbsoluteAt(text, offset + before.length)) return match;
    // A script string with doubled backslashes keeps them.
    const next = before + (hit.includes('\\') ? to.replaceAll('/', hit.includes('\\\\') ? '\\\\' : '\\') : to);
    if (next !== match) count++;
    return next;
  });
  return { text: out, count };
}

// A relative form is worth rewriting only if it names a real path segment and actually changes.
const usefulRelative = (from, to, full) => from && from !== to && from !== full && !/^(\.\.?\/)*\.\.?$/.test(from);

// Markdown link targets: [text](target) and [ref]: target.
const LINK_RE = /(\]\(\s*<?)([^)\s<>]+)|(^[ \t]*\[[^\]\n]+\]:[ \t]+<?)([^\s<>]+)/gm;
const isExternal = (t) => /^[a-z][a-z0-9+.-]*:/i.test(t) || t.startsWith('#') || t.startsWith('/') || t.startsWith('\\');

// A relative link written for the file's original folder, pointed at the same target from where the file
// and the target end up. Only links whose target exists are touched.
function relink(target, origPath, postPath, moves, exists) {
  if (isExternal(target)) return null;
  const cut = target.search(/[#?]/);
  const pathPart = cut < 0 ? target : target.slice(0, cut), tail = cut < 0 ? '' : target.slice(cut);
  if (!pathPart) return null;
  let decoded;
  try { decoded = decodeURI(norm(pathPart)); } catch { return null; }
  const resolved = posix.normalize(posix.join(posix.dirname(origPath), decoded));
  if (resolved.startsWith('..') || !exists(resolved)) return null;
  let next = posix.relative(posix.dirname(postPath), mapPath(resolved, moves)) || '.';
  if (pathPart.endsWith('/') && !next.endsWith('/')) next += '/';
  if (pathPart.startsWith('./') && !next.startsWith('.')) next = './' + next;
  if (pathPart.includes('%20')) next = next.replaceAll(' ', '%20');
  return next === pathPart ? null : next + tail;
}

// Rewrites every move's mentions in text, for a file at origPath (workspace-relative, '/') before organize.
// exists(p) says whether original path p is real. planOrganize and applyOrganize both call this, so the
// plan's counts match what apply writes.
function rewriteText(text, origPath, moves, exists = () => false) {
  if (isIgnoreFile(origPath)) return rewriteIgnore(text, origPath, moves);
  if (isScript(origPath)) return rewritePlain(text, origPath, moves, true);
  const postPath = mapPath(origPath, moves);
  let count = 0;
  const held = [];
  // Links first, then masked, so the plain-text passes below cannot touch them twice.
  text = text.replace(LINK_RE, (match, pre1, t1, pre2, t2) => {
    const pre = pre1 ?? pre2, t = t1 ?? t2;
    const next = relink(t, origPath, postPath, moves, exists);
    if (next) count++;
    held.push(pre + (next ?? t));
    return `\u0000${held.length - 1}\u0000`;
  });
  const plain = rewritePlain(text, origPath, moves);
  text = plain.text.replace(/\u0000(\d+)\u0000/g, (_, n) => held[Number(n)]);
  return { text, count: count + plain.count };
}

// Path mentions outside markdown links. In a script only paths of two or more folders count: a single name
// (Report/, "MasterDataset") can be a URL, a variable or a division, so those are left for scriptLeftovers.
function rewritePlain(text, origPath, moves, script = false) {
  let count = 0;
  moves.forEach((m, i) => {
    const pairs = [[m.from, m.to, script]];
    // Relative mentions are read from where the file sits just before this move, and written from where it sits after.
    const before = posix.dirname(mapPath(origPath, moves.slice(0, i)));
    const after = posix.dirname(mapPath(origPath, moves.slice(0, i + 1)));
    const relFrom = posix.relative(before, m.from), relTo = posix.relative(after, m.to);
    if (usefulRelative(relFrom, relTo, m.from)) pairs.push([relFrom, relTo, true]);
    for (const [a, b, rel] of pairs) {
      if (script && !a.includes('/')) continue;
      const r = replaceMentions(text, a, b, { relative: rel });
      text = r.text;
      count += r.count;
    }
  });
  return { text, count };
}

const isIgnoreFile = (path) => basename(path) === '.gitignore';
const isScript = (path) => SCRIPT_EXT.includes(extname(path).toLowerCase());
// Folder names that change (not only their case): MasterDataset -> model.
const renamed = (moves) => new Set(moves.map((m) => [fold(posix.basename(m.from)), fold(posix.basename(m.to))]).filter(([a, b]) => a !== b).map(([a]) => a));

// Lines of a script that still name a moved folder after the safe rewrites, for a person to check.
function scriptLeftovers(text, origPath, moves) {
  const names = renamed(moves);
  return text.split('\n').flatMap((l, i) => (rewritePlain(l, origPath, moves).count || moves.some((m) => absoluteMentions(l, m.from))
    || [...l.matchAll(/(["'])([^"'\\/]+)\1/g)].some((q) => names.has(fold(q[2]))) ? [i + 1] : []));
}

// .gitignore rules follow the folders they name, so a move never exposes an ignored file to git.
// A bare name (MasterDataset/) matches at any depth and a rule can hold wildcards: those are reported in `left`.
function rewriteIgnore(text, origPath, moves) {
  const base = posix.dirname(origPath), postBase = posix.dirname(mapPath(origPath, moves));
  const names = renamed(moves), left = [];
  let count = 0, n = 0;
  const under = (p, dir) => fold(p) === fold(dir) || fold(p).startsWith(`${fold(dir)}/`);
  const map = (p) => moves.reduce((out, m) => (under(out, m.from) ? m.to + out.slice(m.from.length) : out), p);
  const origins = moves.map((m, i) => originalPath(m.from, moves.slice(0, i)));
  const out = text.split('\n').map((full) => {
    n++;
    const cr = full.endsWith('\r') ? '\r' : '', line = cr ? full.slice(0, -1) : full;
    const [, not, slash, body] = line.match(/^(!?)(\/?)(.*)$/);
    if (!body.trim() || line.startsWith('#')) return full;
    const old = (s) => s.split('/').some((x) => names.has(fold(x)));
    const anchored = slash || /\/./.test(body);
    if (!anchored || body.startsWith('**/')) { if (old(body)) left.push(n); return full; }
    const path = posix.join(base, body), next = map(path);
    const rule = (p, dir) => { const r = posix.relative(postBase, p); return r.startsWith('..') ? null : `${not}${slash || !r.includes('/') ? '/' : ''}${r}${dir ? '/' : ''}`; };
    // A folder inside the ignored one that moves somewhere else needs a rule of its own.
    const folder = path.replace(/\/(\*\*?)?$/, ''), home = map(folder);
    const extra = origins.filter((o) => under(o, folder) && fold(o) !== fold(folder)).map(map).filter((p) => !under(p, home)).map((p) => rule(p, true));
    const first = next === path ? line : rule(next.replace(/\/$/, ''), next.endsWith('/'));
    if (first === null || extra.includes(null)) { left.push(n); return full; }
    if (first === line && !extra.length) { if (old(body)) left.push(n); return full; }
    count++;
    if (old(first)) left.push(n);
    return [first, ...extra].map((l) => l + cr).join('\n');
  });
  return { text: out.join('\n'), count, left };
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
  // A folder already called projects (any case) claims the target first; other aliases (reports, dashboards) follow.
  const named = folders(root).filter((e) => PROJECTS_ALIASES.includes(e.name.toLowerCase()))
    .sort((a, b) => (b.name.toLowerCase() === 'projects') - (a.name.toLowerCase() === 'projects'));
  const projectRoots = [...named, ...folders(root).filter((e) => !named.some((n) => n.name === e.name) && holdsProjects(join(root, e.name), e.name))];
  // Where each projects root sits after its own move: 'projects' if it moves (or already is), else its own name.
  const settled = new Map();
  for (const e of projectRoots) settled.set(e.name, e.name === 'projects' || add(join(root, e.name), join(root, 'projects')) ? 'projects' : e.name);
  // Each project as [where it is now, where it sits after the earlier moves].
  const projects = [];
  for (const top of projectRoots) for (const proj of folders(join(root, top.name))) projects.push([join(root, top.name, proj.name), join(root, settled.get(top.name), proj.name)]);
  // Loose projects sitting at the workspace root move into projects/ (the target must not be a file or a clash).
  const rootNames = new Set(projectRoots.map((e) => e.name));
  for (const e of folders(root)) {
    if (rootNames.has(e.name) || !looksLikeProject(join(root, e.name), e.name)) continue;
    projects.push([join(root, e.name), add(join(root, e.name), join(root, 'projects', e.name)) ? join(root, 'projects', e.name) : join(root, e.name)]);
  }
  for (const [pd, home] of projects) {
    for (const child of folders(pd)) {
      if (isSkippedDir(child.name, { forOrganize: true })) continue;
      const content = entries(join(pd, child.name));
      const model = content.some((x) => x.dir && x.path.toLowerCase().endsWith('.semanticmodel'));
      const report = content.some((x) => x.dir && x.path.toLowerCase().endsWith('.report'));
      const alias = Object.entries(PROJECT_DIR_ALIASES).find(([, xs]) => xs.includes(child.name.toLowerCase()))?.[0];
      const target = model || alias === 'model' ? 'model' : report || alias === 'report' ? 'report' : alias;
      if (target && child.name !== target) add(join(home, child.name), join(home, target));
    }
  }
  const kb = join(root, 'kb');
  for (const e of folders(kb)) {
    if (KB_AREAS.includes(e.name.toLowerCase())) continue;
    const p = join(kb, e.name), schema = join(p, 'schema');
    if (existsSync(schema)) add(schema, join(kb, 'schema', e.name));
    add(p, join(kb, 'library', e.name));
  }
  if (existsSync(kb)) for (const e of readdirSync(kb, { withFileTypes: true }).sort(byName)) if (e.isFile() && !KB_FILES.includes(e.name)) add(join(kb, e.name), join(kb, 'library', e.name));
  const all = entries(root);
  const archived = (rel) => fold(rel).startsWith(`${JOURNAL_DIR.toLowerCase()}/`);
  const files = all.filter((x) => !x.dir && !archived(x.rel) && (REWRITE_EXT.includes(extname(x.path).toLowerCase()) || isScript(x.path) || isIgnoreFile(x.path)));
  const postPath = (p) => mapPath(norm(relative(root, p)), moves);
  const bindings = planBindings(all.filter((x) => x.dir && !archived(x.rel) && fold(x.rel).endsWith('.report')), moves, warnings);
  for (const f of files) {
    const raw = readFileSync(f.path), decoded = raw.toString('utf8');
    const body = decoded.replace(/^\uFEFF/, '');
    if (moves.some((m) => absoluteMentions(body, m.from))) warnings.push({ path: f.rel, reason: 'absolute path mention' });
    const r = rewriteText(body, f.rel, moves, (p) => existsSync(join(root, p)));
    // Not UTF-8 (an old ANSI script): writing it back would damage it, so a person changes it.
    const safe = Buffer.from(decoded, 'utf8').equals(raw);
    if (r.count && safe) rewrites.push({ path: postPath(f.path), count: r.count });
    const left = r.left ?? (isScript(f.path) ? scriptLeftovers(r.text, f.rel, moves) : []);
    if (left.length || (r.count && !safe)) manual.push(`${postPath(f.path)}${safe ? ` (line ${left.slice(0, 10).join(', ')}${left.length > 10 ? ', ...' : ''})` : ' (not UTF-8)'}`);
  }
  const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  rewrites.sort(byPath);
  manual.sort();
  return { moves, rewrites, bindings, manual, skipped, warnings };
}

// A report bound byPath to a model that moves relative to it (e.g. ../../MasterDataset/X.SemanticModel when
// MasterDataset becomes model) needs its definition.pbir path updated, or Power BI Desktop cannot open it.
function planBindings(reports, moves, warnings) {
  const out = [];
  for (const report of reports) {
    const file = join(report.path, 'definition.pbir');
    if (!existsSync(file)) continue;
    let old;
    try { old = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')).datasetReference?.byPath?.path; } catch { old = null; }
    if (typeof old !== 'string' || !old) continue;
    const target = posix.normalize(posix.join(report.rel, norm(old)));
    const next = posix.relative(mapPath(report.rel, moves), mapPath(target, moves));
    const styled = old.includes('\\') ? next.replaceAll('/', '\\') : next;
    if (styled === old) continue;
    if (target.startsWith('..')) { warnings.push({ path: report.rel, reason: 'byPath points outside the workspace; left as is' }); continue; }
    out.push({ path: posix.join(mapPath(report.rel, moves), 'definition.pbir'), from: old, to: styled });
  }
  return out;
}

// Replaces only the byPath value in definition.pbir text, keeping the rest byte for byte.
function rewriteBinding(text, from, to) {
  const out = text.replace(JSON.stringify(from), () => JSON.stringify(to));
  const check = JSON.parse(out.replace(/^\uFEFF/, '')).datasetReference?.byPath?.path;
  if (check !== to) throw new Error(`could not update byPath (${from} -> ${to})`);
  return out;
}

function originalPath(path, moves) { return mapPath(path, [...moves].reverse().map((m) => ({ from: m.to, to: m.from }))); }
function recordRewrite(root, rewrite, moves) {
  const original = originalPath(rewrite.path, moves);
  return { path: rewrite.path, originalPath: original, data: readFileSync(join(root, original)).toString('base64') };
}

// Windows can hold a folder for a moment (search indexer, antivirus, an editor's file watcher): retry briefly.
function renameRetry(a, b) {
  for (let i = 0; ; i++) {
    try { return renameSync(a, b); } catch (e) {
      if (i >= 9 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }
}

export function applyOrganize(root, plan, { exec = () => null, rename = renameRetry } = {}) {
  root = resolve(root);
  const journal = join(root, JOURNAL_DIR, `organize-${Date.now()}.json`);
  mkdirSync(dirname(journal), { recursive: true });
  const bindings = plan.bindings ?? [];
  const record = {
    moves: plan.moves.map((m) => ({ ...m, tracked: false })),
    rewrites: [...plan.rewrites, ...bindings].map((r) => recordRewrite(root, r, plan.moves)),
  };
  writeFileSync(journal, JSON.stringify(record, null, 2) + '\n');
  record.created = [];
  for (const [i, m] of record.moves.entries()) {
    m.done = false;
    const made = mkdirSync(dirname(join(root, m.to)), { recursive: true });
    if (made) record.created.push(norm(relative(root, made.replace(/^\\\\\?\\/, '')))); // Windows may return \\?\C:\...
    // Asked now, not up front: a chained move's `from` only exists once the earlier moves ran.
    try {
      m.tracked = movePath(root, m.from, m.to, isTracked(root, m.from, exec), exec, m.via, rename);
      m.done = true;
    } catch (e) {
      writeFileSync(journal, JSON.stringify(record, null, 2) + '\n');
      const err = new Error(`move ${i + 1} of ${record.moves.length} failed (${m.from} -> ${m.to}): ${e.code ?? e.message}. `
        + `${i} move${i === 1 ? ' was' : 's were'} made and no file text was changed. Undo them with: pbi organize --undo ${norm(relative(root, journal))}`);
      err.journal = journal;
      throw err;
    }
    writeFileSync(journal, JSON.stringify(record, null, 2) + '\n'); // keep the journal true to what happened
  }
  try {
    // Every new text is worked out, and its hash kept, before the first file changes: undo restores a file only while it
    // still holds what was written here.
    const texts = [...plan.rewrites.map((r) => [r.path, newText(r)]), ...bindings.map((b) => [b.path, rewriteBinding(readFileSync(join(root, b.path), 'utf8'), b.from, b.to)])];
    texts.forEach(([, text], i) => { record.rewrites[i].written = hash(text); });
    record.rewritten = true; // from here on, undo restores the recorded file bytes
    writeFileSync(journal, JSON.stringify(record, null, 2) + '\n');
    for (const [path, text] of texts) writeFileSync(join(root, path), text);
  } catch (e) {
    const err = new Error(`the folders were moved, but changing the paths inside files failed: ${e.message}. Undo it all with: pbi organize --undo ${norm(relative(root, journal))}`);
    err.journal = journal;
    throw err;
  }
  return journal;

  function newText(r) {
    const p = join(root, r.path), text = readFileSync(p, 'utf8'), bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
    const { text: rewritten } = rewriteText(text.replace(/^\uFEFF/, ''), originalPath(r.path, plan.moves), plan.moves, (q) => existsSync(join(root, mapPath(q, plan.moves))));
    return bom + rewritten;
  }
}

function isTracked(root, path, exec) { try { return !!exec(['git', '-C', root, 'ls-files', '--error-unmatch', path]); } catch { return false; } }
// Moves one path; returns true when git mv did it. git mv refuses a folder whose tracked files are missing
// from disk (a dirty tree); it checks before moving anything, so a plain rename is then safe.
function movePath(root, from, to, tracked, exec, via, rename = renameRetry) {
  // An empty target folder was allowed by the plan; remove it so the rename (and git mv) cannot fail on Windows.
  const target = join(root, to);
  if (!via && empty(target)) rmdirSync(target);
  const steps = via ? [[from, via], [via, to]] : [[from, to]];
  if (tracked) {
    try {
      exec(['git', '-C', root, 'mv', ...steps[0]]);
    } catch {
      tracked = false;
    }
    if (tracked) {
      for (const [a, b] of steps.slice(1)) exec(['git', '-C', root, 'mv', a, b]);
      return true;
    }
  }
  for (const [a, b] of steps) rename(join(root, a), join(root, b));
  return false;
}

// Returns { kept, copied }: files edited since organize. kept: left as they are. copied: an older journal cannot tell an
// edit from its own change, so the text is restored and the current one is copied next to the journal first.
export function undoOrganize(root, journalPath, { exec = () => null } = {}) {
  root = resolve(root);
  const journal = JSON.parse(readFileSync(resolve(root, journalPath), 'utf8'));
  // Newer journals say which moves ran (on Windows, report/ "exists" when only Report/ does); older ones are judged by the disk.
  const ran = (m) => ('done' in m ? m.done : existsSync(join(root, m.to)));
  for (const m of [...journal.moves].reverse()) if (ran(m)) {
    mkdirSync(dirname(join(root, m.from)), { recursive: true });
    movePath(root, m.to, m.from, m.tracked, exec, m.via && `${m.to}.organize-tmp`);
  }
  const kept = [], copied = [];
  if (journal.rewritten ?? true) for (const r of journal.rewrites) {
    const path = join(root, r.originalPath), old = Buffer.from(r.data, 'base64');
    const now = existsSync(path) ? readFileSync(path) : null;
    if (now?.equals(old)) continue;
    if (now && r.written && hash(now) !== r.written) { kept.push(r.originalPath); continue; }
    if (now && !r.written) {
      const copy = join(root, JOURNAL_DIR, basename(journalPath, '.json'), r.originalPath);
      mkdirSync(dirname(copy), { recursive: true });
      writeFileSync(copy, now);
      copied.push(norm(relative(root, copy)));
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, old);
  }
  // Folders apply created (e.g. kb/library) go again once empty, deepest first.
  for (const dir of [...(journal.created ?? [])].reverse()) removeEmptyTree(join(root, dir));
  return { kept, copied };
}

function removeEmptyTree(dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) removeEmptyTree(join(dir, e.name));
  if (empty(dir)) rmdirSync(dir);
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
