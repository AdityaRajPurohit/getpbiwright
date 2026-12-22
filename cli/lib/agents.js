const START = '<!-- getpbiwright:start -->';
const END = '<!-- getpbiwright:end -->';
const CURSOR_HEAD = '---\ndescription: getPbiWright lean Power BI mode\nalwaysApply: true\n---\n\n';

const id = (r) => r;
const block = (r) => `${START}\n${r}\n${END}`;
const cursor = (r) => CURSOR_HEAD + r;

// skills: the workspace folder this agent reads SKILL.md folders from (each agent's own docs, checked 2026-12-22).
export const AGENTS = {
  claude:   { label: 'Claude Code', verified: true, rulesPath: null, rulesMode: 'file', wrap: id, skills: null, mcp: null },
  'claude-md': { label: 'Claude Code without the plugin (VS Code extension, CLI)', verified: true, rulesPath: 'CLAUDE.md', rulesMode: 'block', wrap: block, skills: null, mcp: { path: '.mcp.json', key: 'mcpServers' } },
  codex:    { label: 'OpenAI Codex', verified: true, rulesPath: 'AGENTS.md', rulesMode: 'block', wrap: block, skills: '.agents/skills', mcp: { path: '.codex/config.toml', key: 'toml' } },
  cursor:   { label: 'Cursor', verified: true, rulesPath: '.cursor/rules/getpbiwright.mdc', rulesMode: 'file', wrap: cursor, skills: '.agents/skills', mcp: { path: '.cursor/mcp.json', key: 'mcpServers' } },
  copilot:  { label: 'GitHub Copilot (VS Code)', verified: true, rulesPath: '.github/copilot-instructions.md', rulesMode: 'block', wrap: block, skills: '.github/skills', mcp: { path: '.vscode/mcp.json', key: 'servers' } },
  gemini:   { label: 'Gemini CLI', verified: true, rulesPath: 'GEMINI.md', rulesMode: 'block', wrap: block, skills: '.agents/skills', mcp: { path: '.gemini/settings.json', key: 'mcpServers' } },
  windsurf: { label: 'Windsurf', verified: false, rulesPath: '.windsurf/rules/getpbiwright.md', rulesMode: 'file', wrap: id, skills: '.agents/skills', mcp: null },
  kiro:     { label: 'Kiro', verified: false, rulesPath: '.kiro/steering/getpbiwright.md', rulesMode: 'file', wrap: id, skills: '.kiro/skills', mcp: { path: '.kiro/settings/mcp.json', key: 'mcpServers' } },
  cline:    { label: 'Cline', verified: false, rulesPath: '.clinerules/getpbiwright.md', rulesMode: 'file', wrap: id, skills: '.cline/skills', mcp: null },
  opencode: { label: 'OpenCode', verified: false, rulesPath: 'AGENTS.md', rulesMode: 'block', wrap: block, skills: '.agents/skills', mcp: null },
  qoder:    { label: 'Qoder', verified: false, rulesPath: '.qoder/rules/getpbiwright.md', rulesMode: 'file', wrap: id, skills: '.qoder/skills', mcp: null },
  antigravity: { label: 'Google Antigravity', verified: false, rulesPath: 'AGENTS.md', rulesMode: 'block', wrap: block, skills: '.agents/skills', mcp: { path: '.agents/mcp_config.json', key: 'mcpServers' } },
};

export const MCP_SERVERS = {
  'powerbi-modeling': { command: 'npx', args: ['-y', '@microsoft/powerbi-modeling-mcp@latest', '--start'] },
  fabric: { command: 'npx', args: ['-y', '@microsoft/fabric-mcp@latest', 'server', 'start', '--mode', 'all'] },
};

export function renderAdapter(agentId, rulesText) {
  return AGENTS[agentId].wrap(rulesText.replace(/\s+$/, '')) + '\n';
}

const esc = (s) => s.replace(/\\/g, '\\\\');
export const tomlString = (s) => `"${esc(s).replace(/"/g, '\\"')}"`;
export const tomlMultiline = (s) => `"""${esc(s).replace(/"""/g, '\\"\\"\\"')}"""`;

export const REPO_SLUG = 'AdityaRajPurohit/getpbiwright';
export const MARKETPLACE = 'getpbiwright';
