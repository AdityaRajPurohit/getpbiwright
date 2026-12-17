import { join } from 'node:path';
import { AGENTS, MCP_SERVERS, REPO_SLUG, renderAdapter, tomlString } from './agents.js';
import { readText, readJson, writeText, writeJson } from './fsutil.js';

const START = '<!-- getpbiwright:start -->';
const END = '<!-- getpbiwright:end -->';
const RULES = new URL('../../rules/getpbiwright.md', import.meta.url);

export const agentIds = () => Object.keys(AGENTS);

function mergeBlock(path, existing, block) {
  const s = existing.indexOf(START), e = existing.indexOf(END);
  if ((s === -1) !== (e === -1) || (s !== -1 && e < s)) {
    throw new Error(`${path}: corrupt getpbiwright markers (found only one, or out of order); fix or remove them and re-run`);
  }
  const trimmed = block.replace(/\n$/, '');
  if (s !== -1) return existing.slice(0, s) + trimmed + existing.slice(e + END.length);
  if (existing === '') return block;
  const sep = /\n\s*\n$/.test(existing) ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
  return existing + sep + block;
}

function mergeMcp(path, abs, key, withType) {
  let cfg;
  try { cfg = readJson(abs) ?? {}; } catch (e) { throw new Error(`${path}: invalid JSON (${e.message}); not modified`); }
  if (cfg === null || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error(`${path}: expected a JSON object; not modified`);
  if (cfg[key] === undefined) cfg[key] = {};
  if (cfg[key] === null || typeof cfg[key] !== 'object' || Array.isArray(cfg[key])) throw new Error(`${path}: "${key}" is not an object; not modified`);
  for (const [name, def] of Object.entries(MCP_SERVERS)) cfg[key][name] = withType ? { type: 'stdio', ...def } : { ...def };
  return JSON.stringify(cfg, null, 2) + '\n';
}

function snippet(id) {
  if (id === 'codex') {
    const toml = Object.entries(MCP_SERVERS).map(([n, d]) =>
      `[mcp_servers.${n}]\ncommand = ${tomlString(d.command)}\nargs = [${d.args.map(tomlString).join(', ')}]`).join('\n\n');
    return `${toml}\n(paste into ~/.codex/config.toml)`;
  }
  const json = JSON.stringify({ mcpServers: MCP_SERVERS }, null, 2);
  const where = {
    windsurf: "Windsurf's MCP config (~/.codeium/windsurf/mcp_config.json)",
    cline: "Cline's MCP settings (MCP Servers > Configure)",
    opencode: 'the "mcp" section of opencode.json (OpenCode uses its own schema: type "local", command as an array; adapt this)',
    qoder: "Qoder's MCP settings",
  }[id];
  return `${json}\n(paste into ${where})`;
}

export function installAgent(root, agentId) {
  const a = Object.hasOwn(AGENTS, agentId) ? AGENTS[agentId] : null;
  if (!a) throw new Error(`unknown agent "${agentId}"; valid: ${agentIds().join(', ')}, all`);
  if (agentId === 'claude') {
    return { written: [], printed: `/plugin marketplace add ${REPO_SLUG}\n/plugin install getpbiwright@${REPO_SLUG.split('/')[1]}` };
  }
  const written = [];
  const put = (rel, next, prev) => {
    if (next !== prev) { writeText(join(root, rel), next); written.push(rel); }
  };
  if (a.rulesPath) {
    const abs = join(root, a.rulesPath);
    const prev = readText(abs);
    const fresh = renderAdapter(agentId, readText(RULES));
    put(a.rulesPath, a.rulesMode === 'block' ? mergeBlock(a.rulesPath, prev, fresh) : fresh, prev);
  }
  let printed = '';
  if (a.mcp) {
    const abs = join(root, a.mcp.path);
    put(a.mcp.path, mergeMcp(a.mcp.path, abs, a.mcp.key, a.mcp.key === 'servers'), readText(abs));
  } else {
    printed = snippet(agentId);
  }
  return { written, printed };
}
