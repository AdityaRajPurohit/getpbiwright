import { readdirSync, existsSync, rmSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { parseTmdl } from './tmdl.js';
import { escapeRe, writeText, readText } from './fsutil.js';
import { SECRET_RE, M_SOURCE_FUNCTIONS, CATALOG_HEADER, SOURCE_FIELDS, SOURCE_ID_RE, JOURNAL_DIR, isSkippedDir as skipDir } from './layout.js';

// The catalog also skips _archive: archived models are history, not the workspace's current models.
const isSkippedDir = (name) => skipDir(name) || name.toLowerCase() === JOURNAL_DIR;

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return isSkippedDir(entry.name) ? [] : walk(path);
    return [path];
  });
}

function directories(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((entry) => {
    if (!entry.isDirectory() || isSkippedDir(entry.name)) return [];
    const path = join(dir, entry.name);
    return [path, ...directories(path)];
  });
}

// Keeps only what identifies a source (server, database, URL without user info). Never returns a credential.
export function safeLabel(value) {
  let text = String(value ?? '').trim().replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1');
  if (/=/.test(text) && /;/.test(text)) {
    const keep = text.split(';').map((part) => part.trim())
      .filter((part) => part && (!part.includes('=') || /^(data source|server|address|initial catalog|database)\s*=/i.test(part)));
    text = keep.join(';');
  }
  return SECRET_RE.test(text) ? '(redacted)' : text;
}

// Every source call in an M expression, in text order (a query can read SQL and a workbook).
function sourceCalls(expr) {
  const found = [];
  for (const [fn, kind] of M_SOURCE_FUNCTIONS) {
    for (let at = expr.indexOf(fn); at >= 0; at = expr.indexOf(fn, at + fn.length)) {
      if (/[A-Za-z0-9_.]/.test(expr[at - 1] ?? '')) continue;
      const call = expr.slice(at + fn.length).match(/^\w*\s*\(/);
      if (!call && fn !== '#table') continue;
      const rest = expr.slice(at + fn.length + (call ? call[0].length : 0));
      const args = rest.match(/^\s*"([^"]+)"(?:\s*,\s*"([^"]+)")?/);
      const label = args ? [args[1], args[2]].filter(Boolean).map(safeLabel).join(' / ') : kind;
      found.push({ at, kind, label });
    }
  }
  // Csv.Document(File.Contents(...)) is one csv source: drop a file call nested right inside another call.
  const sorted = found.sort((a, b) => a.at - b.at);
  return sorted.filter((s, i) => !(s.kind === 'file' && i > 0 && s.at - sorted[i - 1].at < 40))
    .map(({ kind, label }) => ({ kind, label }));
}

// Shared M expressions (definition/expressions.tmdl): name -> sources, so tables that reference one inherit them.
function expressionSources(model) {
  const file = join(model, 'definition', 'expressions.tmdl');
  const map = new Map();
  if (!existsSync(file)) return map;
  const blocks = readText(file).replace(/\r\n/g, '\n').split(/^(?=expression\s)/m);
  for (const block of blocks) {
    const name = block.match(/^expression\s+(?:'([^']+)'|"([^"]+)"|([^\s=]+))/);
    if (name) map.set(name[1] ?? name[2] ?? name[3], sourceCalls(block));
  }
  return map;
}

function referenced(expr, expressions) {
  const out = [];
  for (const [name, sources] of expressions) {
    const esc = escapeRe(name);
    if (new RegExp(`(?<![A-Za-z0-9_])(?:#"${esc}"|${esc})(?![A-Za-z0-9_])`).test(expr)) out.push(...sources);
  }
  return out;
}

function sourceStub(root, src) {
  const slug = src.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 45) || src.kind;
  let id = `${src.kind}-${slug}`.slice(0, 60);
  if (!SOURCE_ID_RE.test(id)) id = src.kind;
  const path = join(root, 'kb', 'sources', `${id}.md`);
  const current = readText(path);
  const values = { id, kind: src.kind, name: src.label };
  if (!current) {
    writeText(path, `---\n${SOURCE_FIELDS.map((field) => `${field}: ${values[field] ?? ''}`).join('\n')}\n---\n\n`);
    return id;
  }
  const lines = current.split('\n');
  const end = lines.indexOf('---', 1);
  if (lines[0] === '---' && end > 0) {
    for (const field of SOURCE_FIELDS) {
      const index = lines.findIndex((line, n) => n > 0 && n < end && line.startsWith(`${field}:`));
      if (index >= 0 && !lines[index].slice(field.length + 1).trim() && values[field]) {
        lines[index] = `${field}: ${values[field]}`;
      }
    }
    for (const field of SOURCE_FIELDS) {
      const close = lines.indexOf('---', 1);
      if (!lines.some((line, n) => n > 0 && n < close && line.startsWith(`${field}:`))) {
        const fieldIndex = SOURCE_FIELDS.indexOf(field);
        const later = SOURCE_FIELDS.slice(fieldIndex + 1);
        const next = lines.findIndex((line, n) => n > 0 && n < close
          && later.some((candidate) => line.startsWith(`${candidate}:`)));
        lines.splice(next < 0 ? close : next, 0, `${field}: ${values[field] ?? ''}`);
      }
    }
    writeText(path, lines.join('\n'));
  }
  return id;
}

function measureFormat(file, line) {
  const lines = readText(file).replace(/\r\n/g, '\n').split('\n');
  const indent = (s) => s.match(/^\s*/)[0].length;
  for (let i = line + 1; i < lines.length; i++) {
    // Back at the measure's own depth (tabs or spaces): the next object starts here.
    if (lines[i].trim() && indent(lines[i]) <= indent(lines[line])) return '';
    const match = lines[i].match(/^\s+formatString:\s*(.+)$/);
    if (match) return match[1].trim();
  }
  return '';
}

function tableSources(table, expressions = new Map()) {
  const raw = readText(table.file).replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let active = false;
  let block = [];
  for (const line of raw) {
    if (/^\S/.test(line)) {
      if (active) blocks.push(block.join('\n'));
      active = /^table\s/.test(line) && line.includes(table.name);
      block = active ? [line] : [];
    } else if (active) block.push(line);
  }
  if (active) blocks.push(block.join('\n'));
  const result = new Map();
  for (const text of blocks) {
    const partitionBlocks = text.split(/(?=^[\t ]+partition\s)/m).slice(1);
    for (const partition of partitionBlocks) {
      // TMDL writes the M either fenced (source = ```...```) or as an indented block under `source =`:
      // everything after `source =` in this partition is the expression either way.
      const at = partition.search(/\bsource\s*=/);
      const expr = at >= 0 ? partition.slice(at) : '';
      const calculated = /partition\s+[^\r\n]*=\s*calculated/.test(partition);
      const found = calculated ? [{ kind: 'dax', label: 'calculated' }] : [...sourceCalls(expr), ...referenced(expr, expressions)];
      for (const src of found) result.set(`${src.kind}:${src.label}`, src);
    }
  }
  return [...result.values()];
}

function connectionCatalog(connectionString) {
  return connectionString.match(/(?:^|;)\s*Initial Catalog\s*=\s*([^;]+)/i)?.[1]?.trim() ?? '';
}

function reportBinding(file, model) {
  let json;
  try {
    json = JSON.parse(readText(file));
  } catch {
    return { unreadable: true };
  }
  const reference = json.datasetReference ?? {};
  if (reference.byPath?.path) {
    const target = resolve(dirname(file), reference.byPath.path);
    return target.toLowerCase() === resolve(model).toLowerCase() ? { label: 'byPath' } : null;
  }
  const connection = reference.byConnection?.connectionString;
  if (!connection) return null;
  return connectionCatalog(connection).toLowerCase() === basename(model).replace(/\.SemanticModel$/i, '').toLowerCase()
    ? { label: `byConnection: ${safeLabel(connection)}` } : { unbound: true };
}

export const findModels = (dir) => directories(dir).filter((item) => item.endsWith('.SemanticModel'));

// The kb/catalog file of a model: its name, with its folders in front when another model in the workspace has that name.
export function catalogFile(root, model, all = findModels(root)) {
  const name = basename(model), twin = (m) => basename(m).toLowerCase() === name.toLowerCase() && resolve(m) !== resolve(model);
  const label = all.some(twin) ? relative(root, model).split(sep).filter((x, i) => x !== '..' && !(i === 0 && /^projects$/i.test(x))).join('__') : name;
  return join(root, 'kb', 'catalog', `${label.replace(/[:*?"<>|]/g, '')}.md`);
}

export function buildCatalog(root, path = root) {
  const files = walk(path);
  const models = findModels(path), all = findModels(root);
  const outputs = [];
  const unbound = new Set();
  for (const model of models) {
    const parsed = walk(model).filter((file) => extname(file).toLowerCase() === '.tmdl')
      .map((file) => ({ file, ...parseTmdl(readText(file), file) }));
    const sources = new Map();
    const expressions = expressionSources(model);
    const tables = parsed.flatMap((item) => item.tables.map((table) => {
      const found = tableSources(table, expressions);
      for (const source of found) sources.set(`${source.kind}:${source.label}`, source);
      return { ...table, kind: [...new Set(found.map((source) => source.kind))].join(', ') || 'M, no external source' };
    }));
    const lines = [CATALOG_HEADER, '', `# ${basename(model)}`, '', '## Sources',
      ...[...sources.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label))
        .map((source) => `- ${source.kind}: ${source.label}`), '', '## Tables',
      ...tables.sort((a, b) => a.name.localeCompare(b.name)).map((table) => `- ${table.name} (${table.kind})`), '', '## Measures',
      ...tables.flatMap((table) => table.measures.map((measure) => {
        const format = measureFormat(measure.file, measure.line - 1);
        return `- ${table.name}.${measure.name}${measure.doc ? ` — ${measure.doc}` : ''}: ${measure.expr.split('\n')[0]}`
          + (format ? ` (format: ${format})` : '');
      })), '', '## Relationships',
      ...parsed.flatMap((item) => item.relationships.filter((rel) => rel.from && rel.to)
        .map((rel) => `- ${rel.from.table}.${rel.from.column} -> ${rel.to.table}.${rel.to.column}`)).sort(), '', '## Reports'];
    for (const file of files.filter((item) => item.endsWith('definition.pbir'))) {
      const binding = reportBinding(file, model);
      if (binding?.unreadable) {
        unbound.add(`- ${relative(path, dirname(file)).replaceAll(sep, '/')} (unreadable definition.pbir)`);
        continue;
      }
      if (binding?.unbound) {
        unbound.add(`- ${relative(path, dirname(file)).replaceAll(sep, '/')} (unbound byConnection)`);
        continue;
      }
      if (!binding) continue;
      const report = dirname(file);
      lines.push(`- ${relative(path, report).replaceAll(sep, '/')} (${binding.label})`);
      const extension = join(report, 'reportExtensions.json');
      if (existsSync(extension)) {
        let json;
        try { json = JSON.parse(readText(extension)); } catch { lines.push('  - (unreadable reportExtensions.json)'); continue; }
        for (const entity of json.entities ?? []) for (const measure of entity.measures ?? []) lines.push(`  - ${measure.name}`);
      }
    }
    for (const source of sources.values()) sourceStub(root, source);
    const output = catalogFile(root, model, all), plain = join(root, 'kb', 'catalog', `${basename(model)}.md`);
    // The file from before a second model took this name would describe only one of them.
    if (output !== plain && readText(plain).startsWith(CATALOG_HEADER)) rmSync(plain);
    writeText(output, lines.join('\n') + '\n');
    outputs.push(output);
  }
  if (unbound.size) {
    const output = join(root, 'kb', 'catalog', '_unbound-reports.md');
    writeText(output, `${CATALOG_HEADER}\n\n## Reports\n${[...unbound].sort().join('\n')}\n`);
    outputs.push(output);
  }
  return outputs;
}

export function runCatalog(root, args, ctx) {
  const path = args?.[0] ? resolve(ctx.cwd, args[0]) : root;
  for (const file of buildCatalog(root, path)) ctx.out(`${relative(root, file).replaceAll(sep, '/') }\n`);
  return 0;
}
