// Which tool calls can change something in a Power BI or Fabric workspace.
// shortcut: reads the call as text, so a script file that calls the API is not seen; upgrade if Claude Code ever reports network writes.
const FABRIC = /^mcp__(?:.*_)?fabric__(.+)$/i;
const FABRIC_READ = /^(?:docs_.+|[a-z0-9]+_(?:list|get|search|download)(?:-.+)?)$/i;
const MODELING = /powerbi-modeling-mcp__(connection|database)_operations$/i;
const LOCAL = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const HOST = /api\.(?:fabric\.microsoft|powerbi)\.com/i;
const FAB_READ = new Set(['ls', 'dir', 'get', 'exists', 'export', 'open', 'cd', 'pwd', 'desc', 'auth', 'config', 'help', 'version']);
const WRITE_METHOD = /(?:^|\s)(?:-X|--request|--method|-m|-Method)[\s:=]*["']?(?:post|put|patch|delete)\b/i;
const CODE_WRITE = /\.(?:post|put|patch|delete)\s*\(|["'](?:post|put|patch|delete)["']/i;
const BODY = /(?:^|\s)(?:-d|--data(?:-\w+)?|--json|-F|--form|-T|--upload-file|--body|-b|-Body|-InFile)(?=[\s:=@'"]|$)/;
const PBI_CMDLET = /\b(?:Publish|New|Set|Add|Remove|Restore)-PowerBI\w+/i;

const localOnly = ({ dataSource, connectionString }) => {
  const sources = dataSource ? [dataSource] : [];
  if (connectionString) sources.push(/(?:^|;)\s*data source\s*=\s*([^;]*)/i.exec(connectionString)?.[1] ?? connectionString);
  return sources.length > 0 && sources.every((s) => LOCAL.test(String(s).trim()));
};

function shellWrite(command) {
  const text = command.replace(/[\\`^]\r?\n/g, ' ');
  for (const m of text.matchAll(/(?:^|[;&|(\n]|\s-c\s+["']?)\s*fab(?:\.exe)?\s+([^;&|\n]*)/gi)) {
    const args = m[1].replace(/^-c\s+["']?/, '').trim();
    // A flag's value can sit before the verb (--profile prod deploy); then the first word is no known read, so it asks.
    const verb = args.split(/\s+/).filter((w) => !w.startsWith('-'))[0]?.replace(/["']/g, '').toLowerCase();
    if (!verb || FAB_READ.has(verb)) continue;
    if (verb === 'api' && !WRITE_METHOD.test(args) && !/\s-i\b|--input/.test(args)) continue;
    return `runs "fab ${args}"`;
  }
  if (PBI_CMDLET.test(text) || (/Invoke-PowerBIRestMethod/i.test(text) && WRITE_METHOD.test(text))) return 'runs a Power BI cmdlet that can write';
  if (HOST.test(text) && (WRITE_METHOD.test(text) || BODY.test(text) || CODE_WRITE.test(text))) return 'sends a write to the Power BI or Fabric API';
  return null;
}

/** @param {string} tool @param {object} input @returns {string | null} what the call does, or null when it only reads. Throws when the call cannot be read. */
export function workspaceWrite(tool, input) {
  const fabric = FABRIC.exec(tool);
  if (fabric) return FABRIC_READ.test(fabric[1]) ? null : `runs the Fabric tool "${fabric[1]}"`;
  const modeling = MODELING.exec(tool);
  if (modeling) {
    const request = input.request;
    const op = request.operation.toLowerCase();
    if (op === 'deploytofabric') return 'deploys a model to a workspace';
    if (op === 'connectfabric' || (op === 'connect' && !localOnly(request))) return 'connects to a model in a workspace, where every edit is live at once';
    return null;
  }
  if (tool === 'Bash' || tool === 'PowerShell' || tool === 'Monitor') return shellWrite(input.command);
  return null;
}
