import { join, dirname } from 'node:path';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { AGENTS, MCP_SERVERS, REPO_SLUG, MARKETPLACE, renderAdapter, tomlString } from './agents.js';
import { readText } from './fsutil.js';
import { wantSkills, writeSkills } from './agent-skills.js';

const START = '<!-- getpbiwright:start -->';
const END = '<!-- getpbiwright:end -->';
const RULES = new URL('../../rules/getpbiwright.md', import.meta.url);

export const agentIds = () => Object.keys(AGENTS);

// Rules files written by an earlier `pbi install` whose managed text differs from this version's rules.
// Read-only and never throws; files without our markers (or with corrupt ones) are skipped.
export function staleRules(root) {
  const rules = readText(RULES);
  const seen = new Set();
  const stale = [];
  for (const [id, a] of Object.entries(AGENTS)) {
    if (!a.rulesPath || seen.has(a.rulesPath)) continue;
    seen.add(a.rulesPath);
    const raw = readText(join(root, a.rulesPath)).replace(/\r\n/g, '\n');
    if (raw === '') continue;
    const fresh = renderAdapter(id, rules).replace(/\n$/, '');
    let current;
    if (a.rulesMode === 'block') {
      const lines = raw.split('\n');
      const s = lines.findIndex((l) => l.trim() === START);
      const e = lines.findIndex((l) => l.trim() === END);
      if (s === -1 || e < s) continue;
      current = lines.slice(s, e + 1).join('\n');
    } else {
      current = raw.replace(/\n$/, '');
    }
    if (current !== fresh) stale.push({ path: a.rulesPath, agent: id });
  }
  return stale;
}

// Markers count only when alone on a line; works on LF-normalised text, keeps everything else byte-for-byte.
function mergeBlock(path, existing, block) {
  const lines = existing.split('\n');
  const at = (m) => lines.flatMap((l, i) => (l.trim() === m ? [i] : []));
  const [s, e] = [at(START), at(END)];
  if (s.length > 1 || e.length > 1 || s.length !== e.length || (s.length && e[0] < s[0])) {
    throw new Error(`${path}: corrupt getpbiwright markers (missing, duplicated or out of order); fix or remove them and re-run`);
  }
  const fresh = block.replace(/\n$/, '');
  if (s.length) return [...lines.slice(0, s[0]), fresh, ...lines.slice(e[0] + 1)].join('\n');
  if (existing === '') return block;
  const sep = /\n\s*\n$/.test(existing) ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
  return existing + sep + block;
}

const servers = (withType, skip = []) => Object.fromEntries(Object.entries(MCP_SERVERS).filter(([n]) => !skip.includes(n)).map(([n, d]) => [n, withType ? { type: 'stdio', ...d } : { ...d }]));

// Returns {next: string|null (null = leave file alone), notes: string[]}. Never throws.
function planMcp(path, text, key, withType, skip = []) {
  const ours = servers(withType, skip);
  const manual = () => ({ next: null, notes: [`${path} has comments, trailing commas or an unexpected shape; not modified. Add these servers by hand:\n${JSON.stringify({ [key]: ours }, null, 2)}`] });
  let cfg = {};
  if (text.trim() !== '') { try { cfg = JSON.parse(text); } catch { return manual(); } }
  if (cfg === null || typeof cfg !== 'object' || Array.isArray(cfg)) return manual();
  if (cfg[key] === undefined) cfg[key] = {};
  const cur = cfg[key];
  if (cur === null || typeof cur !== 'object' || Array.isArray(cur)) return manual();
  const notes = [];
  let changed = false;
  // Servers another plugin already provides: drop our own unmodified copy, keep any entry the user changed.
  for (const n of skip) {
    if (cur[n] !== undefined && isDeepStrictEqual(cur[n], servers(withType)[n])) { delete cur[n]; changed = true; notes.push(`removed duplicate ${n} entry from ${path} (provided by the powerbi-authoring plugin)`); }
  }
  for (const [n, def] of Object.entries(ours)) {
    if (cur[n] === undefined) { cur[n] = def; changed = true; }
    else if (!isDeepStrictEqual(cur[n], def)) notes.push(`kept your existing ${n} entry in ${path} (not updated)`);
  }
  const indent = text.match(/\n([ \t]+)\S/)?.[1] ?? 2;
  return { next: changed ? JSON.stringify(cfg, null, indent) + '\n' : null, notes };
}

const tomlServer = (n, d) => `[mcp_servers.${n}]\ncommand = ${tomlString(d.command)}\nargs = [${d.args.map(tomlString).join(', ')}]\n`;

// Codex's project config. Our tables go at the end, where they cannot land inside another table; servers that are
// already there stay as they are, and a file that defines mcp_servers in another way is left alone.
function planToml(path, text) {
  const heads = text.split('\n').map((l) => /^\s*\[\s*mcp_servers\s*\.\s*["']?([\w-]+)["']?/.exec(l)?.[1]).filter(Boolean);
  const other = text.split('\n').some((l) => /mcp_servers/.test(l.replace(/#.*$/, '')) && !/^\s*\[\s*mcp_servers\s*\./.test(l));
  const missing = Object.entries(MCP_SERVERS).filter(([n]) => !heads.includes(n));
  const add = missing.map(([n, d]) => tomlServer(n, d)).join('\n');
  // A multi-line string left open would swallow what is appended.
  const open = [/"""/g, /'''/g].some((q) => (text.match(q) ?? []).length % 2);
  if (other || open) return { next: null, notes: [`${path} has an unexpected shape; not modified. Add these servers by hand:\n${add}`] };
  const trusted = 'Codex reads this project config only in folders you trust: say yes when it asks.';
  if (!missing.length) return { next: null, notes: [] };
  return { next: `${text.trim() ? `${text.replace(/\s+$/, '')}\n\n` : ''}${add}`, notes: [trusted] };
}

function snippet(id) {
  const json = JSON.stringify({ mcpServers: MCP_SERVERS }, null, 2);
  const where = {
    windsurf: "Windsurf's MCP settings (in Devin Desktop, its successor: .devin/mcp_config.json)",
    cline: "Cline's MCP settings (MCP Servers > Configure)",
    opencode: 'the "mcp" section of opencode.json, in the form your OpenCode version uses: type "local", command as one array, see opencode.ai/docs/mcp-servers',
    qoder: "Qoder's MCP settings",
  }[id];
  return `${json}\n(paste into ${where})`;
}

// opts.skipServers: MCP server names to leave out because another installed plugin already provides them.
// opts.skills: false leaves the skills out. opts.rulesOnly: refresh the rules, touch nothing else (pbi update).
export function installAgent(root, agentId, opts = {}) {
  const id = String(agentId).toLowerCase();
  const a = Object.hasOwn(AGENTS, id) ? AGENTS[id] : null;
  if (!a) throw new Error(`unknown agent "${agentId}"; valid: ${agentIds().join(', ')}, all`);
  if (id === 'claude') {
    return { written: [], printed: `/plugin marketplace add ${REPO_SLUG}\n/plugin install getpbiwright@${MARKETPLACE}` };
  }
  // Phase 1: validate and plan everything (may throw); phase 2: write.
  const plan = [];
  const notes = [];
  const stage = (rel, raw, next) => {
    const prev = raw.replace(/\r\n/g, '\n');
    if (next !== null && next !== prev) plan.push({ rel, text: /\r\n/.test(raw) ? next.replace(/\n/g, '\r\n') : next });
  };
  if (a.rulesPath) {
    const raw = readText(join(root, a.rulesPath));
    const fresh = renderAdapter(id, readText(RULES));
    stage(a.rulesPath, raw, a.rulesMode === 'block' ? mergeBlock(a.rulesPath, raw.replace(/\r\n/g, '\n'), fresh) : fresh);
  }
  if (opts.rulesOnly) {
    // nothing else
  } else if (a.mcp) {
    const raw = readText(join(root, a.mcp.path));
    const text = raw.replace(/\r\n/g, '\n');
    const { next, notes: n } = a.mcp.key === 'toml' ? planToml(a.mcp.path, text) : planMcp(a.mcp.path, text, a.mcp.key, a.mcp.key === 'servers', opts.skipServers);
    stage(a.mcp.path, raw, next);
    notes.push(...n);
  } else {
    notes.push(snippet(id));
  }
  for (const p of plan) {
    mkdirSync(dirname(join(root, p.rel)), { recursive: true });
    writeFileSync(join(root, p.rel), p.text, 'utf8');
  }
  const written = plan.map((p) => p.rel);
  if (a.skills && !opts.rulesOnly) wantSkills(root, opts.skills !== false);
  if (a.skills && opts.skills !== false && !opts.rulesOnly) {
    const s = writeSkills(root, a.skills);
    if (s.written.length) written.push(`${a.skills}/ (${s.written.length} skills)`);
    if (s.kept.length) notes.push(`kept your own version of ${s.kept.join(', ')}`);
  }
  return { written, printed: notes.join('\n') };
}

// Once the getpbiwright plugin is in, it loads the rules and brings the MCP servers: the CLAUDE.md block and our
// own .mcp.json entries would load them twice. Removes our block (the rest of CLAUDE.md stays; a file that held
// only the block is left empty) and our unchanged server entries (entries the user changed stay). Never throws on
// a file it cannot parse: that file is left alone. Returns {written: [paths changed]}.
export function removeClaudeFiles(root, { keep = [] } = {}) {
  const written = [];
  const md = join(root, 'CLAUDE.md');
  const raw = readText(md);
  if (raw) {
    const lines = raw.replace(/\r\n/g, '\n').split('\n');
    const s = lines.findIndex((l) => l.trim() === START);
    const e = lines.findIndex((l) => l.trim() === END);
    if (s !== -1 && e >= s) {
      const rest = [...lines.slice(0, s), ...lines.slice(e + 1)].join('\n').replace(/\n{3,}/g, '\n\n');
      const text = rest.trim() === '' ? '' : rest.replace(/\s+$/, '') + '\n';
      writeFileSync(md, /\r\n/.test(raw) ? text.replace(/\n/g, '\r\n') : text, 'utf8');
      written.push('CLAUDE.md');
    }
  }
  const mcp = join(root, '.mcp.json');
  const mraw = readText(mcp);
  if (mraw.trim()) {
    try {
      const cfg = JSON.parse(mraw);
      const cur = cfg?.mcpServers;
      if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
        let changed = false;
        for (const [n, def] of Object.entries(MCP_SERVERS)) {
          if (!keep.includes(n) && cur[n] !== undefined && (isDeepStrictEqual(cur[n], def) || isDeepStrictEqual(cur[n], { type: 'stdio', ...def }))) { delete cur[n]; changed = true; }
        }
        if (changed && !Object.keys(cur).length && Object.keys(cfg).length === 1) {
          rmSync(mcp); // it held only our servers
          written.push('.mcp.json');
        } else if (changed) {
          const indent = mraw.match(/\n([ \t]+)\S/)?.[1] ?? 2;
          writeFileSync(mcp, JSON.stringify(cfg, null, indent) + '\n', 'utf8');
          written.push('.mcp.json');
        }
      }
    } catch { /* not ours to fix */ }
  }
  return { written };
}

// True when CLAUDE.md holds our managed rules block.
export const hasClaudeBlock = (root) => readText(join(root, 'CLAUDE.md')).split(/\r?\n/).some((l) => l.trim() === START);

// True when our rules for any tool other than Claude Code are in this workspace.
export const hasOtherAgent = (root) => Object.entries(AGENTS).some(([id, a]) => a.rulesPath && id !== 'claude-md'
  && (a.rulesMode === 'file' ? readText(join(root, a.rulesPath)) !== '' : readText(join(root, a.rulesPath)).split(/\r?\n/).some((l) => l.trim() === START)));
