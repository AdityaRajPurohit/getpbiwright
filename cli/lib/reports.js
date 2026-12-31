// The reports of a project: which exist, which model each one reads, and which pages use a measure or column.
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { projectsDirName } from './workspace.js';
import { isSkippedDir } from './layout.js';
import { readText } from './fsutil.js';
import { parseTmdl, unquote } from './tmdl.js';
import { boundModel, collect, folderOf, json, reportRefs, stripCommentsAndStrings, QUALIFIED, SEP } from './audit.js';

const lc = (s) => String(s).toLowerCase();
const inReportDir = (p) => /^report\//i.test(p);

// The name of the published model a report is connected to, or '' when it is bound by path.
function publishedModel(pbirText) {
  const m = String(json(pbirText)?.datasetReference?.byConnection?.connectionString ?? '').match(/initial catalog\s*=\s*("(?:[^"]|"")*"|[^;]*)/i);
  return m ? m[1].trim().replace(/^"|"$/g, '').replace(/""/g, '"') : '';
}

// The *.Report and *.SemanticModel folders under dir, as paths relative to it. Only folder names are read.
function itemFolders(dir, rel = '') {
  const out = [];
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    if (!e.isDirectory() || isSkippedDir(e.name) || lc(e.name) === '_archive') continue;
    const path = rel ? `${rel}/${e.name}` : e.name;
    if (/\.(Report|SemanticModel)$/i.test(e.name)) out.push(path);
    else out.push(...itemFolders(dir, path));
  }
  return out;
}

/**
 * Paths are relative to the project, with /. model is null when the report reads a published model; copy is then the one
 * model folder here with that model's name, if there is one. It may be older or newer than the published model.
 * A project with reports in report/ keeps them there: a report in model/ is the one Desktop saves beside the model.
 * shortcut: one report per name, report/ before any other folder; list both when a real project needs two of the same name.
 * @returns {{ name: string, path: string, model: string | null, copy?: string }[]}
 */
export function listReports(root, project) {
  const dir = join(root, projectsDirName(root), project);
  if (!existsSync(dir)) return [];
  const folders = itemFolders(dir);
  const models = new Map(folders.filter((p) => /\.SemanticModel$/i.test(p)).map((p) => [lc(p), p]));
  const byName = new Map();
  const all = folders.filter((p) => /\.Report$/i.test(p) && existsSync(join(dir, p, 'definition.pbir')));
  const found = all.filter((p) => !/^model\//i.test(p) || !all.some(inReportDir))
    .sort((a, b) => inReportDir(b) - inReportDir(a) || a.localeCompare(b));
  for (const path of found) {
    const name = path.split('/').at(-1).replace(/\.Report$/i, '');
    if (byName.has(lc(name))) continue;
    const text = readText(join(dir, path, 'definition.pbir'));
    const to = boundModel({ report: path, text });
    const published = lc(publishedModel(text));
    const copies = published ? [...models.values()].filter((m) => lc(m.split('/').at(-1)) === `${published}.semanticmodel`) : [];
    byName.set(lc(name), { name, path, model: to && (models.get(to) ?? to), ...(copies.length === 1 ? { copy: copies[0] } : {}) });
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Other reports on the same model: publishing the model changes them too. */
export function siblings(reports, name) {
  const me = reports.find((r) => lc(r.name) === lc(name));
  return me?.model ? reports.filter((r) => r !== me && r.model && lc(r.model) === lc(me.model)).map((r) => r.name) : [];
}

// "Overview, Finance" as names. A name that holds a comma itself counts as one report.
function splitNames(value, reports) {
  const v = String(value ?? '').trim();
  if (!v) return [];
  return reports.some((r) => lc(r.name) === lc(v)) ? [v] : v.split(',').map((s) => s.trim()).filter(Boolean);
}

/** The reports a request is about: its report field, else the only report there is, else none (unknown). */
export function reportsOf(req, reports) {
  const named = splitNames(req.meta.report, reports);
  if (named.length) return named.map((n) => reports.find((r) => lc(r.name) === lc(n))?.name ?? n);
  return reports.length === 1 ? [reports[0].name] : [];
}

/** The value for a request's report field, spelled as the folders are. Throws when a name is not a report here. */
export function checkReport(root, project, value) {
  const reports = listReports(root, project);
  const names = splitNames(value, reports).map((n) => {
    const hit = reports.find((r) => lc(r.name) === lc(n));
    if (!hit) throw new Error(`no such report: ${n} (reports in ${project}: ${reports.map((r) => r.name).join(', ') || 'none'})`);
    return hit.name;
  });
  return [...new Set(names)].join(', ');
}

const key = (table, name) => `${lc(table)}${SEP}${lc(name)}`;

// `Sales[Margin]`, `'Dim Date'[Year]`, or a measure on its own: `[Margin]`, `Margin`.
function parseObject(object) {
  const s = String(object ?? '').trim();
  const m = s.match(/^([^[\]]*)\[([^\]]+)\]$/);
  if (m) return { table: unquote(m[1]), name: m[2].trim() };
  if (!s || /[[\]]/.test(s)) throw new Error(`cannot read "${s}": write it as Table[Measure], Table[Column] or [Measure]`);
  return { table: '', name: s };
}

// What the DAX refers to. An unqualified [Name] is a measure of the model, else a column of the table it stands in.
function daxRefs(dax, home, measureHome) {
  const expr = stripCommentsAndStrings(dax);
  const out = [...expr.matchAll(QUALIFIED)].map((m) => key((m[1] ?? m[2]).replace(/''/g, "'"), m[3]));
  for (const m of expr.replace(QUALIFIED, ' ').matchAll(/\[([^\]]+)\]/g)) out.push(key(measureHome.get(lc(m[1])) ?? home, m[1]));
  return out;
}

// Adds to `used` every item whose DAX leads to something in it, however many steps away. Returns the items added.
function spread(items, used) {
  const added = [];
  for (let grew = true; grew;) {
    grew = false;
    for (const it of items) {
      if (used.has(it.key) || !it.refs.some((r) => used.has(r))) continue;
      used.add(it.key);
      added.push(it);
      grew = true;
    }
  }
  return added;
}

function modelItems(files) {
  const tables = Object.keys(files).sort().flatMap((f) => parseTmdl(files[f], f).tables);
  const measureHome = new Map(tables.flatMap((t) => t.measures.map((m) => [lc(m.name), t.name])));
  const item = (t, o, measure) => ({ key: key(t.name, o.name), label: `${t.name}[${o.name}]`, name: o.name, measure, refs: o.expr ? daxRefs(o.expr, t.name, measureHome) : [] });
  return { measureHome, items: tables.flatMap((t) => [...t.measures.map((m) => item(t, m, true)), ...t.columns.map((c) => item(t, c, false))]) };
}

// Pages of one report that use something in `used`, and whether the report uses it anywhere at all.
function pagesUsing(parts, model, used) {
  const all = new Set(used);
  const ext = json(parts.find((p) => /\/definition\/reportExtensions\.json$/i.test(p.path))?.text ?? '');
  const own = (ext?.entities ?? []).flatMap((e) => (e.measures ?? []).map((m) => [e.name, m]));
  const home = new Map([...model.measureHome, ...own.map(([t, m]) => [lc(m.name), t])]);
  let hit = spread(own.map(([t, m]) => ({ key: key(t, m.name), refs: daxRefs(m.expression ?? '', t, home) })), all).length > 0;
  const uses = (texts) => {
    const { refs, dax } = reportRefs(texts);
    return [...refs].some((r) => all.has(r)) || dax.some((d) => daxRefs(d, '', home).some((r) => all.has(r)));
  };

  const pages = new Map(); // page folder or section: { name, texts }
  const rest = [];
  let filters = null;
  for (const p of parts) {
    const id = p.path.match(/\/definition\/pages\/([^/]+)\//i)?.[1];
    if (id) {
      if (!pages.has(id)) pages.set(id, { name: id, texts: [] });
      pages.get(id).texts.push(p.text);
      if (/\/page\.json$/i.test(p.path)) pages.get(id).name = json(p.text)?.displayName || id;
      continue;
    }
    const top = /\/report\.json$/i.test(p.path) ? json(p.text) : null;
    if (!top) { rest.push(p.text); continue; }
    // The older format keeps every page inside report.json.
    const { sections, ...other } = top;
    for (const s of Array.isArray(sections) ? sections : []) pages.set(s.name ?? s.displayName, { name: s.displayName || s.name, texts: [JSON.stringify(s)] });
    filters = JSON.stringify(other.filterConfig ?? other.filters ?? null);
    rest.push(JSON.stringify(other));
  }
  // A filter on the whole report reaches every page.
  const everyPage = filters !== null && uses([filters]);
  const names = [...pages.values()].filter((p) => everyPage || uses(p.texts)).map((p) => p.name);
  hit ||= names.length > 0 || uses(rest);
  return { hit, pages: [...new Set(names)].sort((a, b) => a.localeCompare(b)) };
}

/**
 * Fields the visuals and filters ask for that the model on disk does not have. null: the model is not in this folder.
 * Bookmarks and formatting are left out: they often keep old names that no longer show.
 * @returns {{ page: string, field: string }[] | null}
 */
export function brokenFields(root, project, report) {
  const { files, reports: parts } = collect(join(root, projectsDirName(root), project));
  const model = report.model ?? report.copy;
  const own = Object.fromEntries(Object.entries(files).filter(([f]) => model && lc(folderOf(f, 'SemanticModel')) === lc(model)));
  if (!Object.keys(own).length) return null;
  const mine = parts.filter((p) => p.report === report.path);
  const ext = json(mine.find((p) => /\/definition\/reportExtensions\.json$/i.test(p.path))?.text ?? '');
  const known = new Set([...modelItems(own).items.map((i) => i.key),
    ...(ext?.entities ?? []).flatMap((e) => (e.measures ?? []).map((m) => key(e.name, m.name)))]);
  const out = new Map();
  const look = (page, ...bits) => {
    for (const [k, field] of reportRefs(bits.filter(Boolean).map((b) => JSON.stringify(b))).labels) if (!known.has(k)) out.set(`${page}${SEP}${k}`, { page, field });
  };
  const pageName = (id) => json(mine.find((p) => p.path.toLowerCase().endsWith(`/definition/pages/${lc(id)}/page.json`))?.text ?? '')?.displayName || id;
  for (const p of mine) {
    const o = json(p.text);
    const [, id, file] = p.path.match(/\/definition\/pages\/([^/]+)\/(?:.*\/)?(page|visual)\.json$/i) ?? [];
    if (id) look(pageName(id), file.toLowerCase() === 'visual' ? o?.visual?.query : null, o?.filterConfig);
    else if (/\/report\.json$/i.test(p.path)) {
      look('every page', o?.filterConfig);
      for (const s of Array.isArray(o?.sections) ? o.sections : []) for (const v of s.visualContainers ?? []) look(s.displayName || s.name, json(v.config ?? '')?.singleVisual?.prototypeQuery);
    }
  }
  return [...out.values()];
}

/**
 * Where a measure or column is used, directly or through other measures. A report with no pages listed uses it
 * outside its pages: in a bookmark or a report-level measure.
 * shortcut: relationships, roles, calculated tables and calculation items are not followed; add them when people ask "can I delete this".
 * @returns {{ reports: { report: string, pages: string[] }[], measures: string[] }}
 */
export function usesOf(root, project, object) {
  const target = parseObject(object);
  const { files, reports: parts } = collect(join(root, projectsDirName(root), project));
  const byModel = new Map();
  for (const f of Object.keys(files)) {
    const k = lc(folderOf(f, 'SemanticModel'));
    byModel.set(k, { ...byModel.get(k), [f]: files[f] });
  }
  const scan = (model) => {
    const own = model.items.filter((i) => lc(i.name) === lc(target.name) && (target.table ? i.key === key(target.table, target.name) : i.measure));
    const used = new Set(target.table ? [key(target.table, target.name)] : own.map((i) => i.key));
    return { ...model, found: own.length > 0, measures: spread(model.items, used).filter((i) => i.measure).map((i) => i.label), used };
  };
  const models = new Map([...byModel].map(([k, own]) => [k, scan(modelItems(own))]));
  const none = scan({ items: [], measureHome: new Map() });

  const reports = [];
  for (const r of listReports(root, project)) {
    const mine = parts.filter((p) => p.report === r.path && !/\.pbir$/i.test(p.path));
    // A report on a model that is not in this folder could read any of them.
    const own = r.model && models.get(lc(r.model));
    const hits = (own ? [own] : models.size ? [...models.values()] : [none]).map((m) => pagesUsing(mine, m, m.used)).filter((h) => h.hit);
    if (hits.length) reports.push({ report: r.name, pages: [...new Set(hits.flatMap((h) => h.pages))] });
  }
  if (!reports.length && ![...models.values()].some((m) => m.found)) throw new Error(`no such measure or column in ${project}: ${object}`);
  return { reports, measures: [...new Set([...models.values()].flatMap((m) => m.measures))].sort((a, b) => a.localeCompare(b)) };
}
