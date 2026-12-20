import { readdirSync, existsSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { parseTmdl } from './tmdl.js';
import { writeText, readText } from './fsutil.js';
import { SECRET_RE, M_SOURCE_FUNCTIONS, CATALOG_HEADER, SOURCE_FIELDS, SOURCE_ID_RE, isSkippedDir } from './layout.js';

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

function sourceInfo(expr) {
  for (const [fn, kind] of M_SOURCE_FUNCTIONS) {
    const at = expr.indexOf(fn);
    if (at < 0) continue;
    const call = expr.slice(at + fn.length).match(/^\w*\s*\(/);
    if (!call) continue;
    const args = expr.slice(at + fn.length + call[0].length).match(/^\s*"([^"]+)"(?:\s*,\s*"([^"]+)")?/);
    return { kind, label: args ? [args[1], args[2]].filter(Boolean).map(safeLabel).join(' / ') : kind };
  }
  return null;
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
  for (let i = line; i < lines.length; i++) {
    if (i > line && /^\S/.test(lines[i])) return '';
    if (i > line && /^    \S/.test(lines[i])) return '';
    const match = lines[i].match(/^\s+formatString:\s*(.+)$/);
    if (match) return match[1].trim();
  }
  return '';
}

function tableSources(table) {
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
      const expr = partition.match(/source\s*=\s*```([\s\S]*?)```/)?.[1] ?? '';
      const src = sourceInfo(expr) ?? (/partition\s+[^\r\n]*=\s*calculated/.test(partition)
        ? { kind: 'dax', label: 'calculated' } : null);
      if (src) result.set(`${src.kind}:${src.label}`, src);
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

export function buildCatalog(root, path = root) {
  const files = walk(path);
  const models = directories(path).filter((item) => item.endsWith('.SemanticModel'));
  const outputs = [];
  const unbound = new Set();
  for (const model of models) {
    const parsed = walk(model).filter((file) => extname(file).toLowerCase() === '.tmdl')
      .map((file) => ({ file, ...parseTmdl(readText(file), file) }));
    const sources = new Map();
    const tables = parsed.flatMap((item) => item.tables.map((table) => {
      const found = tableSources(table);
      for (const source of found) sources.set(`${source.kind}:${source.label}`, source);
      return { ...table, kind: [...new Set(found.map((source) => source.kind))].join(', ') || 'unknown' };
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
        const json = JSON.parse(readText(extension));
        for (const entity of json.entities ?? []) for (const measure of entity.measures ?? []) lines.push(`  - ${measure.name}`);
      }
    }
    for (const source of sources.values()) sourceStub(root, source);
    const output = join(root, 'kb', 'catalog', `${basename(model)}.md`);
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
