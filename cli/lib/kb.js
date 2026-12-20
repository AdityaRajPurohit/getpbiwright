import { readdirSync, existsSync, statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readText, writeText } from './fsutil.js';
import { readSettings } from './workspace.js';
import { FACT_TYPES, FACT_FIELDS, EVIDENCE, SCOPES, QUESTION_STATUS, SOURCE_FIELDS, SOURCE_ID_RE, SOURCE_KINDS, KB_AREAS, MAX_SEARCH_BYTES, isSkippedDir, isTextFile, isBinary, assertNoSecret } from './layout.js';
export { FACT_TYPES };

const mdFiles = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md')).sort() : []);
const factsDir = (root) => join(root, 'kb', 'facts');
const today = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export function parseFact(text) {
  const m = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: text.trim() };
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].replace(/\s+#.*$/, '').trim();
  }
  return { meta, body: m[2].trim() };
}

export const slugify = (s) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');

export function listFacts(root) {
  return mdFiles(factsDir(root)).map((file) => ({ file, ...parseFact(readText(join(factsDir(root), file))) }));
}

export function addFact(root, { type, subject, body, source, project, system, evidence = 'fact', scope, status, owner_role, date = today() }) {
  if (!FACT_TYPES.includes(type)) throw new Error(`unknown fact type: ${type} (valid: ${FACT_TYPES.join(', ')})`);
  subject = (subject ?? '').trim();
  body = (body ?? '').trim();
  if (!subject) throw new Error('subject is required');
  if (!body) throw new Error('body is required');
  if (type === 'open-question' && status === undefined) status = 'open';
  for (const [key, value, allowed] of [['evidence', evidence, EVIDENCE], ['scope', scope, SCOPES], ['status', status, QUESTION_STATUS]])
    if (value !== undefined && !allowed.includes(value)) throw new Error(`invalid ${key}: ${value}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`invalid date: ${date}`);
  for (const [k, v] of Object.entries({ type, subject, body, source: source ?? '', project: project ?? '', system: system ?? '', evidence, scope: scope ?? '', status: status ?? '', owner_role: owner_role ?? '' })) {
    assertNoSecret(v, k);
    if (/[\r\n]|\s#/.test(v)) throw new Error(`invalid ${k}: must not contain a newline or ' #'`);
  }
  const dup = listFacts(root).find((f) => f.meta.type === type && (f.meta.subject ?? '').toLowerCase() === subject.toLowerCase());
  if (dup) { buildIndex(root); return { status: 'exists', file: dup.file }; }
  const slug = slugify(subject) || 'fact';
  let file = `${date}-${slug}-${type}.md`;
  for (let n = 2; existsSync(join(factsDir(root), file)); n++) file = `${date}-${slug}-${n}-${type}.md`;
  const fm = [`type: ${type}`, `subject: ${subject}`, `source: ${source ?? ''}`, ...(project ? [`project: ${project}`] : []), ...(system ? [`system: ${system}`] : []), ...(evidence !== 'fact' ? [`evidence: ${evidence}`] : []), ...(scope ? [`scope: ${scope}`] : []), ...(status ? [`status: ${status}`] : []), ...(owner_role ? [`owner_role: ${owner_role}`] : []), `verified: ${date}`];
  writeText(join(factsDir(root), file), `---\n${fm.join('\n')}\n---\n${body}\n`);
  buildIndex(root);
  return { status: 'created', file };
}

export function touchFact(file, date = today()) {
  if (!existsSync(file)) throw new Error(`no such fact file: ${file}`);
  const t = readText(file).replace(/\r\n/g, '\n');
  if (!/^---\n[\s\S]*?\n---(\n|$)/.test(t)) throw new Error(`no frontmatter in fact file: ${file}`);
  const out = /^verified:.*$/m.test(t)
    ? t.replace(/^verified:.*$/m, `verified: ${date}`)
    : t.replace(/\n---\n/, `\nverified: ${date}\n---\n`);
  writeText(file, out);
}

export function buildIndex(root) {
  const facts = listFacts(root);
  const schemaCount = walkFiles(join(root, 'kb', 'schema')).filter((f) => isTextFile(f)).length;
  const lines = ['# KB index', '', `${facts.length} facts · ${schemaCount} schema objects`];
  for (const type of FACT_TYPES) {
    const of = facts.filter((f) => f.meta.type === type);
    if (!of.length) continue;
    lines.push('', `## ${type}`);
    for (const f of of) lines.push(`- ${f.meta.subject}: ${f.body.split('\n')[0]} (facts/${f.file})`);
  }
  for (const area of ['sources', 'catalog']) {
    const areaDir = join(root, 'kb', area);
    const files = walkFiles(areaDir).map((f) => f.slice(areaDir.length + 1).replaceAll('\\', '/'));
    const entries = area === 'sources'
      ? files.map((file) => {
        const { meta } = parseFact(readText(join(areaDir, file)));
        return `- sources/${file}: ${meta.name} (${meta.kind})`;
      })
      : files.map((file) => `- catalog/${file}`);
    lines.push('', `## ${area}`, ...(entries.length ? entries : ['- none']));
  }
  for (const area of ['schema', 'library']) {
    const counts = new Map();
    for (const f of walkFiles(join(root, 'kb', area))) {
      const rel = f.slice(join(root, 'kb', area).length + 1).replaceAll('\\', '/');
      const top = rel.split('/')[0]; counts.set(top, (counts.get(top) ?? 0) + 1);
    }
    lines.push('', `## ${area}`, ...[...counts].sort().map(([name, count]) => `- ${name}: ${count}`));
  }
  const text = lines.join('\n') + '\n';
  writeText(join(root, 'kb', 'INDEX.md'), text);
  return text;
}

const walkFiles = (dir) => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? (isSkippedDir(e.name) ? [] : walkFiles(p)) : [p];
  });
};

export function addSource(root, input) {
  const values = Object.fromEntries(SOURCE_FIELDS.map((k) => [k, input[k] ?? '']));
  if (!SOURCE_ID_RE.test(values.id)) throw new Error(`invalid source id: ${values.id}`);
  if (!SOURCE_KINDS.includes(values.kind)) throw new Error(`invalid source kind: ${values.kind}`);
  if (!values.name.trim()) throw new Error('source name is required');
  const body = (input.notes ?? '').trim();
  for (const [k, v] of [...Object.entries(values), ['notes', body]]) {
    assertNoSecret(v, k);
    if (/[\r\n]|\s#/.test(v)) throw new Error(`invalid ${k}: must not contain a newline or ' #'`);
  }
  const file = `kb/sources/${values.id}.md`, path = join(root, 'kb', 'sources', `${values.id}.md`);
  if (existsSync(path)) throw new Error(`source exists: ${values.id}`);
  const frontmatter = SOURCE_FIELDS.map((key) => `${key}: ${values[key]}`).join('\n');
  writeText(path, `---\n${frontmatter}\n---\n${body ? `${body}\n` : ''}`);
  buildIndex(root);
  return file;
}

export function listSources(root) { return mdFiles(join(root, 'kb', 'sources')); }

export function formatSources(root) {
  return listSources(root).map((file) => {
    const { meta } = parseFact(readText(join(root, 'kb', 'sources', file)));
    return `${meta.id} (${meta.kind}): ${meta.name}`;
  });
}

// Searches text files recursively while keeping the existing compact facts output.
export function findFacts(root, term) {
  const t = term.toLowerCase();
  const out = [];
  for (const f of listFacts(root)) {
    const subject = f.meta.subject ?? '';
    if (`${subject}\n${f.body}`.toLowerCase().includes(t))
      out.push(`facts/${f.file}: - ${subject || f.file}: ${f.body.split('\n')[0]}`);
  }
  for (const area of KB_AREAS.filter((a) => a !== 'facts')) for (const file of walkFiles(join(root, 'kb', area))) {
    if (!isTextFile(file) || statSync(file).size > MAX_SEARCH_BYTES) continue;
    const buf = readFileSync(file);
    if (isBinary(buf)) continue;
    const rel = file.slice(join(root, 'kb', area).length + 1).replaceAll('\\', '/');
    for (const l of buf.toString('utf8').split(/\r?\n/)) if (l.toLowerCase().includes(t)) out.push(`${area}/${rel}: ${l}`);
  }
  return out;
}

export function staleFacts(root) {
  const dir = join(root, 'kb', 'schema');
  const schema = walkFiles(dir).filter((f) => /\.(?:md|sql)$/i.test(f)).map((f) => f.slice(dir.length + 1).replaceAll('\\', '/'));
  if (!schema.length) return [];
  return listFacts(root).filter(({ meta }) => {
    const subject = meta.subject ?? '';
    if (!/^[^\s.]+(\.[^\s.]+)?$/.test(subject)) return false;
    const [obj, col] = subject.split('.');
    const matches = schema.filter((n) => n.toLowerCase() === `${obj.toLowerCase()}.md` || n.toLowerCase().endsWith(`/${obj.toLowerCase()}.md`) || n.toLowerCase().endsWith(`/${obj.toLowerCase()}.sql`) || n.toLowerCase() === `${obj.toLowerCase()}.sql` || n.toLowerCase().endsWith(`.${obj.toLowerCase()}.sql`) || n.toLowerCase().endsWith(`.${obj.toLowerCase()}.md`));
    if (!matches.length) return true;
    if (!col) return false;
    const prefix = `- ${col.toLowerCase()} `;
    return !matches.some((n) => readText(join(dir, n)).split(/\r?\n/).some((l) => l.toLowerCase().startsWith(prefix)));
  }).map((f) => f.file);
}

export function promoteDraft(root, file) {
  if (!existsSync(join(factsDir(root), file))) throw new Error(`no such fact file: ${file} (looked in kb/facts/)`);
  const { meta, body } = parseFact(readText(join(factsDir(root), file)));
  const map = new Map();
  const put = (term, ph) => { if (term && !map.has(term.toLowerCase())) map.set(term.toLowerCase(), ph); };
  const segs = (meta.subject ?? '').split('.');
  segs.forEach((s, i) => put(s.trim(), i === 0 ? '<Table>' : '<Column>'));
  put(meta.project, '<Project>');
  put(readSettings(root).name, '<Client>');
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // single pass, longest term first, so placeholders are never rescanned
  const terms = [...map.keys()].sort((a, b) => b.length - a.length).map(esc);
  const re = new RegExp([...terms, '\\d{3,}'].join('|'), 'gi');
  const scrub = (s) => s.replace(re, (m) => map.get(m.toLowerCase()) ?? '<n>');
  const subject = segs.map((_, i) => (i === 0 ? '<Table>' : '<Column>')).join('.');
  return `---\ntype: ${meta.type}\nsubject: ${subject}\n---\n${scrub(body)}\n\n<!-- review before opening a PR: scrubbing is best-effort -->\n`;
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const capLine = (head, body, tail, max = 200) =>
  (head + body + tail).length > max
    ? head + body.slice(0, Math.max(0, max - head.length - tail.length - 1)) + '…' + tail
    : head + body + tail;

// Index-format fact lines whose subject (or its last '.' segment, if >= 4 chars) appears as a whole word in text.
export function recallLines(root, text, max = 10) {
  const out = [];
  for (const f of listFacts(root)) {
    const subject = f.meta.subject ?? '';
    if (!subject) continue;
    const last = subject.split('.').pop();
    const terms = [subject, ...(last !== subject && last.length >= 4 ? [last] : [])];
    if (terms.some((t) => new RegExp(`(?<![A-Za-z0-9_])${escRe(t)}(?![A-Za-z0-9_])`, 'i').test(text)))
      out.push(capLine(`- ${subject}: `, f.body.split('\n')[0], ` (facts/${f.file})`));
    if (out.length >= max) break;
  }
  return out;
}
