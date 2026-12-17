import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { readText, writeText } from './fsutil.js';
import { readSettings } from './workspace.js';

export const FACT_TYPES = ['column-meaning', 'use-this-source', 'measure', 'gotcha', 'rule', 'decision'];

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

export function addFact(root, { type, subject, body, source, project, date = today() }) {
  if (!FACT_TYPES.includes(type)) throw new Error(`unknown fact type: ${type} (valid: ${FACT_TYPES.join(', ')})`);
  subject = (subject ?? '').trim();
  body = (body ?? '').trim();
  if (!subject) throw new Error('subject is required');
  if (!body) throw new Error('body is required');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`invalid date: ${date}`);
  for (const [k, v] of Object.entries({ subject, source: source ?? '', project: project ?? '' })) {
    if (/[\r\n]|\s#/.test(v)) throw new Error(`invalid ${k}: must not contain a newline or ' #'`);
  }
  const dup = listFacts(root).find((f) => f.meta.type === type && (f.meta.subject ?? '').toLowerCase() === subject.toLowerCase());
  if (dup) { buildIndex(root); return { status: 'exists', file: dup.file }; }
  const slug = slugify(subject) || 'fact';
  let file = `${date}-${slug}-${type}.md`;
  for (let n = 2; existsSync(join(factsDir(root), file)); n++) file = `${date}-${slug}-${n}-${type}.md`;
  const fm = [`type: ${type}`, `subject: ${subject}`, `source: ${source ?? ''}`, ...(project ? [`project: ${project}`] : []), `verified: ${date}`];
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
  const schema = mdFiles(join(root, 'kb', 'schema')).length;
  const lines = ['# KB index', '', `${facts.length} facts · ${schema} schema objects`];
  for (const type of FACT_TYPES) {
    const of = facts.filter((f) => f.meta.type === type);
    if (!of.length) continue;
    lines.push('', `## ${type}`);
    for (const f of of) lines.push(`- ${f.meta.subject}: ${f.body.split('\n')[0]} (facts/${f.file})`);
  }
  const text = lines.join('\n') + '\n';
  writeText(join(root, 'kb', 'INDEX.md'), text);
  return text;
}

// Searches every fact file (subject + full body, so facts not yet in INDEX.md are found) and kb/schema/*.md.
export function findFacts(root, term) {
  const t = term.toLowerCase();
  const out = [];
  for (const f of listFacts(root)) {
    const subject = f.meta.subject ?? '';
    if (`${subject}\n${f.body}`.toLowerCase().includes(t))
      out.push(`facts/${f.file}: - ${subject || f.file}: ${f.body.split('\n')[0]}`);
  }
  for (const f of mdFiles(join(root, 'kb', 'schema'))) {
    for (const l of readText(join(root, 'kb', 'schema', f)).split(/\r?\n/)) if (l.toLowerCase().includes(t)) out.push(`schema/${f}: ${l}`);
  }
  return out;
}

export function staleFacts(root) {
  const dir = join(root, 'kb', 'schema');
  const schema = mdFiles(dir);
  if (!schema.length) return [];
  return listFacts(root).filter(({ meta }) => {
    const subject = meta.subject ?? '';
    if (!/^[^\s.]+(\.[^\s.]+)?$/.test(subject)) return false;
    const [obj, col] = subject.split('.');
    const f = schema.find((n) => n.toLowerCase() === `${obj.toLowerCase()}.md`);
    if (!f) return true;
    if (!col) return false;
    const prefix = `- ${col.toLowerCase()} `;
    return !readText(join(dir, f)).split(/\r?\n/).some((l) => l.toLowerCase().startsWith(prefix));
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
