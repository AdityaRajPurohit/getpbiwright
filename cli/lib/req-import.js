// Import requirements from pasted text saved as a file, or from files in requirements/inbox/.
// Default is a dry run that prints proposals; apply writes through addReq/changeReq and moves the original.
import { readdirSync, readFileSync, existsSync, copyFileSync, rmSync, mkdirSync, constants } from 'node:fs';
import { join, basename, dirname, extname, resolve, relative } from 'node:path';
import { parseCsv, readXlsx } from './table.js';
import {
  resolveProject, reqDir, listReqs, addReq, changeReq, setReport, appendEvent, findByExternalRef, hasSecret, sha256, refreshViews, withProjectLock,
} from './req.js';
import { checkReport } from './reports.js';

export const IMPORT_EXT = ['.md', '.txt', '.csv', '.xlsx'];
const ALIASES = {
  external_ref: ['id', 'work item id', 'workitem id', 'issue key', 'key', 'issue id', 'external id', 'external ref', 'ref', 'ticket'],
  title: ['title', 'summary', 'name', 'subject'],
  description: ['description', 'details', 'body', 'user story', 'story', 'request'],
  url: ['url', 'link', 'external url', 'web url'],
  acceptance: ['acceptance criteria', 'acceptance', 'ac'],
  report: ['report', 'report name'],
};
const norm = (s) => String(s ?? '').replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim();
const fieldOf = (header) => {
  const h = header.trim().toLowerCase().replace(/[_.]+/g, ' ').replace(/\s+/g, ' ');
  return Object.keys(ALIASES).find((k) => ALIASES[k].includes(h));
};
const shorten = (s, n = 80) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// One item per .md/.txt file. Leading "Key: value" lines (ID, Title, URL) are read; the whole file stays the original.
export function itemsFromText(text) {
  const t = norm(text);
  if (!t) return [];
  const item = { original: t };
  for (const line of t.split('\n').slice(0, 15)) {
    const m = line.match(/^\s*(?:\*\*)?([A-Za-z][\w .]{0,30}?)(?:\*\*)?\s*:\s*(.+)$/);
    const f = m && fieldOf(m[1]);
    if (f && f !== 'description' && f !== 'acceptance' && !item[f]) item[f] = m[2].trim();
  }
  // Text under an "Acceptance criteria" heading or label, up to the next markdown heading.
  const ls = t.split('\n');
  const at = ls.findIndex((l) => /^(#+\s*)?(\*\*)?acceptance criteria(\*\*)?:?(\*\*)?\s*$/i.test(l.trim()));
  if (at >= 0) {
    const end = ls.findIndex((l, i) => i > at && /^#+\s/.test(l));
    const ac = ls.slice(at + 1, end < 0 ? undefined : end).join('\n').trim();
    if (ac) item.acceptance = ac;
  }
  item.title ||= t.split('\n').map((l) => l.replace(/^#+\s*/, '').trim()).find((l) => l && !/^[\w ]{1,30}:\s/.test(l)) ?? shorten(t);
  item.title = shorten(item.title);
  return [item];
}

// One item per row. The original keeps every non-empty column as "Header: value", verbatim.
export function itemsFromRows(rows) {
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => String(h).trim());
  const map = head.map(fieldOf);
  return rows.slice(1).map((r) => {
    const item = {};
    const lines = [];
    head.forEach((h, i) => {
      const v = norm(r[i]);
      if (!v) return;
      lines.push(v.includes('\n') ? `${h}:\n${v}` : `${h}: ${v}`);
      if (map[i] && !item[map[i]]) item[map[i]] = v;
    });
    item.original = lines.join('\n');
    item.title = shorten(item.title || item.description || item.original);
    return item;
  }).filter((i) => i.original);
}

export function readItems(file) {
  const ext = extname(file).toLowerCase();
  if (ext === '.xlsx') return itemsFromRows(readXlsx(readFileSync(file)));
  const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  if (ext === '.csv') return itemsFromRows(parseCsv(text));
  if (ext === '.md' || ext === '.txt') return itemsFromText(text);
  throw new Error(`unsupported file type: ${ext} (supported: ${IMPORT_EXT.join(', ')})`);
}

const words = (s) => new Set(String(s).toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
export function similarity(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / (A.size + B.size - n);
}

// kind: new | duplicate | change | possible-duplicate | refused. related: similar REQs worth a look.
export function classify(item, reqs, seen = new Map()) {
  if (hasSecret(item.original)) return { kind: 'refused', note: 'contains a credential or token; remove it from the source first' };
  const ref = item.external_ref;
  if (ref && seen.has(ref.toLowerCase())) return { kind: 'duplicate', note: `same external_ref as item ${seen.get(ref.toLowerCase())} in this import` };
  const byRef = findByExternalRef(reqs, ref);
  if (byRef) {
    return norm(byRef.sections['Original request']) === norm(item.original)
      ? { kind: 'duplicate', target: byRef.meta.id, note: `same external_ref ${ref}, same text` }
      : { kind: 'change', target: byRef.meta.id, note: `same external_ref ${ref}, text changed` };
  }
  const scored = reqs.map((q) => ({ id: q.meta.id, s: similarity(`${item.title}\n${item.original}`, `${q.meta.title}\n${q.sections['Original request']}`) }))
    .filter((x) => x.s >= 0.3).sort((a, b) => b.s - a.s);
  if (scored[0]?.s >= 0.6) return { kind: 'possible-duplicate', target: scored[0].id, note: `text ${Math.round(scored[0].s * 100)}% similar` };
  return { kind: 'new', related: scored.slice(0, 3).map((x) => x.id) };
}

function sources(root, project, file) {
  const inbox = join(reqDir(root, project), 'inbox');
  if (file) {
    const p = resolve(file);
    if (!existsSync(p)) throw new Error(`no such file: ${file}`);
    return [p];
  }
  if (!existsSync(inbox)) return [];
  return readdirSync(inbox).filter((f) => IMPORT_EXT.includes(extname(f).toLowerCase())).sort().map((f) => join(inbox, f));
}

export function planImport(root, { project, file }) {
  project = resolveProject(root, project);
  const reqs = listReqs(reqDir(root, project));
  const seen = new Map();
  const plan = [];
  let n = 0;
  for (const src of sources(root, project, file)) {
    let items;
    try { items = readItems(src); } catch (e) { plan.push({ file: src, error: e.message, items: [] }); continue; }
    const out = [];
    for (const item of items) {
      n++;
      const c = classify(item, reqs, seen);
      // Another tool's Report column can hold anything: a name that is not a report here never stops an import.
      if (item.report) try { item.report = checkReport(root, project, item.report); } catch { item.reportMissing = shorten(item.report); item.report = ''; }
      if (item.external_ref && !seen.has(item.external_ref.toLowerCase())) seen.set(item.external_ref.toLowerCase(), n);
      out.push({ n, item, ...c });
    }
    plan.push({ file: src, items: out });
  }
  return { project, plan };
}

export function formatPlan(root, { project, plan }) {
  if (!plan.length) return `nothing to import in projects/${project}/requirements/inbox/\n`;
  const lines = [`Import proposals for ${project} (nothing written yet):`];
  for (const f of plan) {
    lines.push('', `${relative(root, f.file).replace(/\\/g, '/')}${f.error ? `: error: ${f.error}` : ''}`);
    for (const p of f.items) {
      const what = { new: 'new', duplicate: `duplicate${p.target ? ` of ${p.target}` : ''}`, change: `change to ${p.target}`,
        'possible-duplicate': `possible duplicate of ${p.target}`, refused: 'refused' }[p.kind];
      const extra = [p.item.reportMissing && `report "${p.item.reportMissing}" not found in ${project}, left empty`, p.note, p.related?.length ? `related: ${p.related.join(', ')} (enhances/modifies/conflicts?)` : ''].filter(Boolean).join('; ');
      lines.push(`  [${p.n}] ${what}: ${p.item.title}${p.item.external_ref ? ` (${p.item.external_ref})` : ''}${extra ? `: ${extra}` : ''}`);
    }
  }
  lines.push('', 'Show these to the user. After "yes": pbi req import --apply (add --include-possible to add possible duplicates as new).');
  return lines.join('\n') + '\n';
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');

// Planning and writing under one lock: a parallel import cannot add the same external_ref twice.
export function applyImport(root, o) {
  // The views are rebuilt once, also when an item stops the import halfway.
  return withProjectLock(root, o.project, () => { try { return applyLocked(root, o); } finally { refreshViews(root, resolveProject(root, o.project)); } });
}

function applyLocked(root, o) {
  const planned = planImport(root, o);
  const { project } = planned;
  const dir = reqDir(root, project);
  const reqs = listReqs(dir);
  const inbox = join(dir, 'inbox');
  const results = [];
  for (const f of planned.plan) {
    if (f.error) { results.push(`${basename(f.file)}: skipped (${f.error})`); continue; }
    const done = [];
    let skippedPossible = false;
    for (const p of f.items) {
      const source = o.source || `inbox:${basename(f.file)}`;
      const common = { project, session: o.session, actor: o.actor, source, noRefresh: true };
      if (p.kind === 'new' || (p.kind === 'possible-duplicate' && o.includePossible)) {
        const r = addReq(root, { ...common, title: p.item.title, original: p.item.original, acceptance: p.item.acceptance,
          external_ref: p.item.external_ref, external_url: p.item.url, report: p.item.report, reason: `imported from ${basename(f.file)}` });
        done.push(`new ${r.id}`);
      } else if (p.kind === 'change') {
        const r = changeReq(root, { ...common, id: p.target, original: p.item.original,
          ...(p.item.acceptance ? { acceptance: p.item.acceptance } : {}),
          reason: `re-import of ${p.item.external_ref} from ${basename(f.file)}: text changed` });
        done.push(`change ${r.id} v${r.version}`);
        const current = reqs.find((q) => q.meta.id === r.id)?.meta.report ?? '';
        if (p.item.report && p.item.report !== current) setReport(root, { ...common, id: r.id, report: p.item.report });
      } else if (p.kind === 'duplicate') done.push(`duplicate${p.target ? ` ${p.target}` : ''} skipped`);
      else if (p.kind === 'possible-duplicate') { done.push(`possible duplicate of ${p.target} skipped`); skippedPossible = true; }
      else done.push(`[${p.n}] refused`);
    }
    // A file with items left for the user to decide stays in the inbox.
    if (skippedPossible || f.items.some((p) => p.kind === 'refused')) { results.push(`${basename(f.file)}: ${done.join(', ')}; kept in inbox`); continue; }
    const buf = readFileSync(f.file);
    mkdirSync(join(dir, 'processed'), { recursive: true });
    // Never overwrite an archived original: claim the name exclusively, add -2, -3 on a clash.
    let dest;
    for (let n = 1; ; n++) {
      const ext = extname(f.file), stem = basename(f.file, ext);
      dest = join(dir, 'processed', `${stamp()}-${stem}${n > 1 ? `-${n}` : ''}${ext}`);
      try { copyFileSync(f.file, dest, constants.COPYFILE_EXCL); break; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    // Only a file directly in inbox/ is ours to move; a sibling such as inbox-backup/ is not.
    const inInbox = relative(resolve(inbox), dirname(resolve(f.file))) === '';
    if (inInbox) rmSync(f.file);
    appendEvent(dir, { req_id: done.map((d) => d.match(/REQ-\d+/)?.[0]).filter(Boolean).join(', '), type: 'import', field: 'file',
      old: relative(dir, f.file).replace(/\\/g, '/'), new: relative(dir, dest).replace(/\\/g, '/'),
      reason: `sha256 ${sha256(buf)}; ${done.join(', ')}`, source: o.source || 'inbox', session: o.session ?? process.env.PBI_SESSION ?? '', actor: o.actor ?? 'agent' });
    results.push(`${basename(f.file)}: ${done.join(', ')}; ${inInbox ? 'moved' : 'copied'} to processed/`);
  }
  return { project, results };
}
