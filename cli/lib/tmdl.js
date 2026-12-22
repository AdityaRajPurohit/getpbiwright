// Small indent-based TMDL reader: tables, columns, measures, relationships and `///` doc comments, plus `uses`:
// the other DAX in the file (RLS filters, calculated tables, calculation items, functions, format strings) and the
// columns hierarchies are built on. Not a full TMDL parser. It reads only what `pbi audit` needs.

const level = (line) => {
  const ws = line.match(/^[\t ]*/)[0];
  const tabs = (ws.match(/\t/g) ?? []).length;
  return tabs + Math.floor((ws.length - tabs) / 4);
};

export function unquote(s) {
  s = s.trim();
  return s.length >= 2 && s.startsWith("'") && s.endsWith("'") ? s.slice(1, -1).replace(/''/g, "'") : s;
}

// Reads a name (quoted or bare) from the start of s. Returns [name, rest].
function takeName(s) {
  s = s.trimStart();
  if (s[0] === "'") {
    let i = 1;
    for (; i < s.length; i++) {
      if (s[i] !== "'") continue;
      if (s[i + 1] === "'") i++;
      else break;
    }
    return [s.slice(1, i).replace(/''/g, "'"), s.slice(i + 1)];
  }
  const m = s.match(/^[^\s=:]+/);
  return m ? [m[0], s.slice(m[0].length)] : ['', s];
}

// `Table.Column`, `'Dim Table'.Column`, `Table.'My Column'`.
function parseRef(s) {
  s = s.trim();
  if (s[0] === "'") {
    const [table, rest] = takeName(s);
    return { table, column: unquote(rest.replace(/^\./, '')) };
  }
  const dot = s.indexOf('.');
  return dot < 0 ? { table: s, column: '' } : { table: s.slice(0, dot), column: unquote(s.slice(dot + 1)) };
}

// Expression after `=`: single line, ``` fenced block, or indented lines below the header.
function readExpr(lines, i, first) {
  first = first.trim();
  if (first.length > 6 && first.startsWith('```') && first.endsWith('```')) return { expr: first.slice(3, -3).trim(), last: i };
  if (first.startsWith('```')) {
    const parts = [first.slice(3)];
    let j = i + 1;
    for (; j < lines.length; j++) {
      if (lines[j].trim().startsWith('```')) break;
      parts.push(lines[j].trim());
    }
    return { expr: parts.join('\n').trim(), last: j };
  }
  if (first) return { expr: first, last: i };
  const parts = [];
  let j = i + 1;
  for (; j < lines.length; j++) {
    if (!lines[j].trim()) {
      let k = j + 1;
      while (k < lines.length && !lines[k].trim()) k++;
      if (k < lines.length && level(lines[k]) >= 3) { parts.push(''); continue; }
      break;
    }
    if (level(lines[j]) < 3) break;
    parts.push(lines[j].trim());
  }
  return { expr: parts.join('\n').trim(), last: j - 1 };
}

function applyRelProp(rel, key, value) {
  if (key === 'fromColumn') rel.from = parseRef(value);
  else if (key === 'toColumn') rel.to = parseRef(value);
  else if (key === 'fromCardinality') rel.fromCard = value.trim();
  else if (key === 'toCardinality') rel.toCard = value.trim();
  else if (key === 'crossFilteringBehavior') rel.bidirectional = value.trim() === 'bothDirections';
  rel.manyToMany = rel.fromCard === 'many' && rel.toCard === 'many';
}

// Metadata lines never reference a model object in DAX.
const META = /^(annotation|extendedProperty|changedProperty|lineageTag|sourceLineageTag|sourceColumn|description|displayFolder|formatString|dataType|summarizeBy)\b/;

// uses: { table, text } is DAX in which a bare [Name] means `table`; { table, column } is a direct reference.
export function parseTmdl(text, file = '') {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const tables = [];
  const relationships = [];
  const uses = [];
  let inM = false; // inside a partition whose source is M, not DAX
  let cur = null;
  let doc = [];
  let hasChild = false;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t) { doc = []; continue; }
    if (t.startsWith('///')) { doc.push(t.replace(/^\/\/\/\s?/, '')); continue; }
    const myDoc = doc.join(' ');
    doc = [];
    const lv = level(raw);
    if (lv === 0) {
      hasChild = false;
      const m = t.match(/^(table|relationship)\s+(.*)$/);
      inM = false;
      if (!m) {
        cur = /^(role|function)\s/.test(t) ? { kind: 'dax', table: '' } : null;
        if (cur) uses.push({ table: '', text: t });
        continue;
      }
      const [name] = takeName(m[2]);
      if (m[1] === 'table') {
        const obj = { name, file, line: i + 1, doc: myDoc, columns: [], measures: [], sortBy: [] };
        tables.push(obj);
        cur = { kind: 'table', obj };
      } else {
        const obj = { name, file, line: i + 1, doc: myDoc, from: null, to: null, fromCard: 'many', toCard: 'one', bidirectional: false, manyToMany: false };
        relationships.push(obj);
        cur = { kind: 'relationship', obj };
      }
      continue;
    }
    if (!cur) continue;
    if (cur.kind === 'dax') {
      const perm = t.match(/^tablePermission\s+(.*)$/);
      if (perm) {
        const [name, rest] = takeName(perm[1]);
        cur.table = name;
        uses.push({ table: name, text: rest });
      } else if (!META.test(t)) uses.push({ table: cur.table, text: t });
      continue;
    }
    if (cur.kind === 'relationship') {
      const kv = lv === 1 && t.match(/^(\w+):\s*(.*)$/);
      if (kv) applyRelProp(cur.obj, kv[1], kv[2]);
      continue;
    }
    if (lv === 1) {
      hasChild = false;
      const m = t.match(/^(column|measure)\s+(.*)$/);
      inM = /^partition\s/.test(t) && !/=\s*calculated\s*$/.test(t);
      if (!m) continue;
      const [name, rest] = takeName(m[2]);
      const item = { name, file, line: i + 1, doc: myDoc, expr: '' };
      const eq = rest.match(/^\s*=\s*(.*)$/);
      if (eq) {
        const r = readExpr(lines, i, eq[1]);
        item.expr = r.expr;
        i = r.last;
      }
      cur.obj[m[1] === 'column' ? 'columns' : 'measures'].push(item);
      hasChild = m[1] === 'column';
      continue;
    }
    const sb = lv === 2 && hasChild && t.match(/^sortByColumn:\s*(.+)$/);
    if (sb) { cur.obj.sortBy.push(unquote(sb[1])); continue; }
    const col = t.match(/^(?:column|groupByColumn):\s*(.+)$/);
    if (col) uses.push({ table: cur.obj.name, column: unquote(col[1]) });
    else if (!inM && !META.test(t)) uses.push({ table: cur.obj.name, text: t });
  }
  return { tables, relationships, uses };
}
