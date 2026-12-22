import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readText, readJson, writeText } from '../cli/lib/fsutil.js';
import { AGENTS, MCP_SERVERS, renderAdapter, tomlString, tomlMultiline } from '../cli/lib/agents.js';

import { withFeatures } from './features.js';

const yamlString = (s) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

function skills(root) {
  return readdirSync(join(root, 'skills')).sort().map((name) => {
    const m = readText(join(root, 'skills', name, 'SKILL.md')).replace(/\r\n/g, '\n').match(/^---\nname: (.+)\ndescription: (.+)\n---\n([\s\S]*)$/);
    if (!m) throw new Error(`bad SKILL.md frontmatter: ${name}`);
    return { name, description: m[2].trim(), body: m[3].trim() };
  });
}

// Every generated file as [relative path, content], in a stable order.
function outputs(root) {
  const rules = readText(join(root, 'rules', 'getpbiwright.md'));
  const out = [];
  for (const [id, a] of Object.entries(AGENTS)) {
    if (a.rulesPath) out.push([`adapters/${id}/${a.rulesPath}`, renderAdapter(id, rules)]);
  }
  for (const s of skills(root)) {
    out.push([`commands/${s.name}.toml`, `description = ${tomlString(s.description)}\nprompt = ${tomlMultiline('\n' + s.body)}\n`]);
    out.push([`.opencode/command/${s.name}.md`, `---\ndescription: ${yamlString(s.description)}\n---\n\n${s.body}\n`]);
  }
  const version = readJson(join(root, 'package.json')).version;
  out.push(['gemini-extension.json', JSON.stringify({ name: 'getpbiwright', version, contextFileName: 'GEMINI.md', mcpServers: MCP_SERVERS }, null, 2) + '\n']);
  // Gemini resolves contextFileName from the extension root, so GEMINI.md is also written there.
  out.push(['GEMINI.md', renderAdapter('gemini', rules)]);
  out.push(['README.md', withFeatures(readText(join(root, 'README.md')).replace(/\r\n/g, '\n'))]);
  return out;
}

export function buildAll(root) {
  return outputs(root).map(([p, c]) => (writeText(join(root, p), c), p));
}

export function checkDrift(root) {
  return outputs(root).filter(([p, c]) => readText(join(root, p)).replace(/\r\n/g, '\n') !== c).map(([p]) => p);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  for (const p of buildAll(root)) console.log(p);
}
