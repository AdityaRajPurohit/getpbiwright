import { readdirSync, readFileSync, statSync, lstatSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseTmdl } from './tmdl.js';

const SKIP = /(^|[\\/])(node_modules|\.git)([\\/]|$)/;
const AUTO_DATE = /^(LocalDateTable|DateTableTemplate)_/i;
const HAS_REASON = /reason:/i;
const SEP = '\u0001'; // table/column key separator; cannot appear in a name
const posix = (p) => p.replace(/\\/g, '/');
const stripCommentsAndStrings = (s) => s.replace(/"(?:[^"]|"")*"|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ');
const lc = (s) => s.toLowerCase();

const NOISE = /"(?:[^"]|"")*"|'(?:[^']|'')*'|\[[^\]]*\]|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
export const normalizeDax = (s) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '').replace(/\s+/g, '').toLowerCase();

// Expression of a KB measure fact: first `code span`, else the whole body.
const kbExpr = (body) => (body.match(/`([^`]+)`/)?.[1] ?? body);

const QUALIFIED = /(?:'((?:[^']|'')+)'|\b([A-Za-z_]\w*))\[([^\]]+)\]/g;
const mentions = (expr, name) =>
  expr.includes(`'${name.replace(/'/g, "''")}'`) || (/^[A-Za-z_]\w*$/.test(name) && new RegExp(`\\b${name}\\b`, 'i').test(expr));

function collect(root) {
  const files = {};
  const reports = [];
  const walk = (p) => {
    if (statSync(p).isFile()) { files[posix(p === root ? p.split(/[\\/]/).pop() : p)] = readFileSync(p, 'utf8'); return; }
    for (const rel of readdirSync(p, { recursive: true })) {
      if (SKIP.test(rel)) continue;
      const abs = join(p, rel);
      // lstat: skip symlinks (broken or pointing outside the project) and anything that is not a plain file.
      let st;
      try { st = lstatSync(abs); } catch { continue; }
      if (!st.isFile()) continue;
      if (/\.tmdl$/i.test(rel)) files[posix(rel)] = readFileSync(abs, 'utf8');
      else if (/\.json$/i.test(rel) && /(^|[\\/])[^\\/]+\.Report[\\/]/i.test(rel)) reports.push(readFileSync(abs, 'utf8'));
    }
  };
  walk(resolve(root));
  return { files, reports };
}

// Fields a report uses: objects shaped { Expression: { SourceRef: { Entity } }, Property }.
function reportRefs(reports) {
  const refs = new Set();
  const visit = (o) => {
    if (Array.isArray(o)) return o.forEach(visit);
    if (!o || typeof o !== 'object') return;
    const entity = o.Expression?.SourceRef?.Entity;
    if (typeof entity === 'string' && typeof o.Property === 'string') refs.add(`${lc(entity)}${SEP}${lc(o.Property)}`);
    Object.values(o).forEach(visit);
  };
  for (const text of reports) { try { visit(JSON.parse(text)); } catch { /* not JSON, ignore */ } }
  return refs;
}

// A `/` is safe when the divisor is a nonzero number written in the expression (/ 100, / 1000000, / 12.5).
// Anything else (a column, a measure, a parenthesised expression, a literal zero) can be zero or blank.
const LITERAL_DIVISOR = /^\s*[+-]?(\d[\d_,]*(?:\.\d+)?|\.\d+)(?![\w.[(])/;
function hasRiskyDivide(expr) {
  for (let i = expr.indexOf('/'); i !== -1; i = expr.indexOf('/', i + 1)) {
    const lit = LITERAL_DIVISOR.exec(expr.slice(i + 1));
    if (!lit || Number(lit[1].replace(/[_,]/g, '')) === 0) return true;
  }
  return false;
}

export function auditProject(root, { strict = false, files = null, reports = [], kbMeasures = [] } = {}) {
  if (!files) ({ files, reports } = collect(root));
  const tables = [];
  const rels = [];
  const names = Object.keys(files).filter((f) => /\.tmdl$/i.test(f)).sort();
  for (const f of names) {
    const p = parseTmdl(files[f], f);
    tables.push(...p.tables);
    rels.push(...p.relationships);
  }
  const findings = [];
  const add = (rule, severity, obj, subject, message) =>
    findings.push({ rule, severity: strict ? 'error' : severity, file: obj.file, line: obj.line, subject, message });

  const skipped = new Set(); // tables already reported; their columns are not reported again
  const auto = tables.filter((t) => AUTO_DATE.test(t.name));
  for (const t of auto) {
    skipped.add(t);
    add('auto-date-table', 'error', t, t.name, 'auto date/time table: turn off auto date/time and use one shared date table');
  }

  // A reason may sit above the relationship, or in the description of either table it joins (the modeling
  // tools can set a table description but not a relationship's).
  const tableReason = (ref) => !!ref && tables.some((t) => lc(t.name) === lc(ref.table) && HAS_REASON.test(t.doc));
  for (const r of rels) {
    if (!(r.bidirectional || r.manyToMany) || HAS_REASON.test(r.doc) || tableReason(r.from) || tableReason(r.to)) continue;
    const kind = r.manyToMany ? 'many-to-many' : 'bidirectional';
    add('relationship-no-reason', 'error', r, r.name, `${kind} relationship without a "/// reason:" comment above it`);
  }

  for (const t of tables) {
    for (const m of t.measures) {
      if (HAS_REASON.test(m.doc) || !hasRiskyDivide(m.expr.replace(NOISE, ''))) continue;
      add('divide-unguarded', 'error', m, `${t.name}[${m.name}]`, 'uses "/" so a zero or blank denominator errors: use DIVIDE()');
    }
  }

  // Which tables sit on the many side (facts) and which relationships touch each table.
  const side = (r, end) => (end === 'from' ? r.fromCard : r.toCard);
  const whole = rels.filter((r) => r.from && r.to); // ignore relationships missing an endpoint
  const touching = (name) => whole.filter((r) => lc(r.from.table) === lc(name) || lc(r.to.table) === lc(name));
  const facts = new Set(whole.flatMap((r) => ['from', 'to'].filter((e) => side(r, e) === 'many').map((e) => lc(r[e].table))));
  for (const t of tables) {
    if (skipped.has(t) || facts.has(lc(t.name)) || !t.columns.length) continue;
    const rs = touching(t.name);
    if (rs.length !== 1) continue;
    const other = lc((lc(rs[0].from.table) === lc(t.name) ? rs[0].to : rs[0].from).table);
    const fact = tables.find((x) => lc(x.name) === other);
    if (!fact || !facts.has(other)) continue;
    const have = new Set(fact.columns.map((c) => lc(c.name)));
    if (t.columns.every((c) => have.has(lc(c.name)))) {
      skipped.add(t);
      add('dim-duplicates-fact-column', 'warning', t, t.name, `every column already exists on ${fact.name}, which is its only fact: use them there (a dim pays off only when 2+ facts share it)`);
    }
  }

  const kb = kbMeasures.map((k) => ({ subject: k.subject, expr: normalizeDax(kbExpr(k.body)) })).filter((k) => k.expr);
  for (const t of tables) {
    for (const m of t.measures) {
      const hit = kb.find((k) => k.expr === normalizeDax(m.expr) && lc(k.subject) !== lc(m.name));
      if (hit) add('duplicate-kb-measure', 'warning', m, `${t.name}[${m.name}]`, `same expression as KB measure "${hit.subject}": reuse it`);
    }
  }

  // Unused checks need a report to judge against; without one they would flag everything.
  const unusedChecked = reports.length > 0;
  if (unusedChecked) {
    const fromReport = reportRefs(reports);
    const colUsed = new Set(); // table|column
    const tableUsed = new Set();
    const key = (t, c) => `${lc(t)}${SEP}${lc(c)}`;
    const useCol = (t, c) => { colUsed.add(key(t, c)); tableUsed.add(lc(t)); };
    for (const r of rels) for (const e of [r.from, r.to]) if (e) useCol(e.table, e.column);
    for (const k of fromReport) { const [t, c] = k.split(SEP); useCol(t, c); }
    for (const t of tables) {
      for (const c of t.sortBy) useCol(t.name, c);
      for (const item of [...t.measures, ...t.columns]) {
        if (!item.expr) continue;
        const expr = stripCommentsAndStrings(item.expr);
        for (const m of expr.matchAll(QUALIFIED)) useCol((m[1] ?? m[2]).replace(/''/g, "'"), m[3]);
        // Unqualified [Name] refers to this table; qualified refs were handled above.
        for (const m of expr.replace(QUALIFIED, ' ').matchAll(/\[([^\]]+)\]/g)) colUsed.add(key(t.name, m[1]));
        for (const o of tables) if (o !== t && mentions(expr, o.name)) tableUsed.add(lc(o.name));
      }
    }
    for (const t of tables) {
      if (skipped.has(t)) continue;
      if (!tableUsed.has(lc(t.name))) {
        skipped.add(t);
        add('unused-table', 'warning', t, t.name, 'no relationship, measure or report field uses this table');
        continue;
      }
      for (const c of t.columns) {
        if (!colUsed.has(key(t.name, c.name))) add('unused-column', 'warning', c, `${t.name}[${c.name}]`, 'no relationship, measure or report field uses this column');
      }
    }
  }

  findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return { findings, tmdlFiles: names.length, unusedChecked };
}
