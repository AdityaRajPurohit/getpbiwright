import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initWorkspace } from '../cli/lib/workspace.js';
import { workspaceWrite } from '../hooks/guard.js';

const FABRIC = 'mcp__plugin_getpbiwright_fabric__';
const MODEL = 'mcp__plugin_powerbi-authoring_powerbi-modeling-mcp__';
const sh = (command) => workspaceWrite('Bash', { command });
const asks = (r, label) => assert.equal(typeof r, 'string', label);

test('Fabric: known reads pass, everything else asks', () => {
  for (const t of ['core_list-items', 'core_get-item-definition', 'core_search-catalog', 'docs_best-practices', 'docs_item-definitions', 'onelake_list-files', 'onelake_download-file', 'jobs_get-item-schedule'])
    assert.equal(workspaceWrite(FABRIC + t, {}), null, t);
  for (const t of ['core_update-item-definition', 'core_create-item', 'core_delete-item', 'core_move-item', 'jobs_run-on-demand-item-job', 'datafactory_execute-query', 'onelake_upload-file', 'core_something-new', 'brand-new'])
    asks(workspaceWrite(FABRIC + t, {}), t);
  asks(workspaceWrite('mcp__fabric__core_delete-item', {}), 'server added by hand');
});

test('modeling MCP: live workspaces ask, local models pass', () => {
  const conn = (request) => workspaceWrite(`${MODEL}connection_operations`, { request });
  asks(conn({ operation: 'ConnectFabric', workspaceName: 'W', semanticModelName: 'M' }));
  asks(conn({ operation: 'connectfabric' }), 'any case');
  asks(conn({ operation: 'Connect', dataSource: 'powerbi://api.powerbi.com/v1.0/myorg/W' }));
  asks(conn({ operation: 'Connect', connectionString: 'Data Source=powerbi://api.powerbi.com/v1.0/myorg/W;Initial Catalog=M' }));
  asks(conn({ operation: 'Connect', dataSource: 'asazure://x.asazure.windows.net/s' }));
  asks(conn({ operation: 'Connect', dataSource: 'localhost:5000', connectionString: 'Data Source=powerbi://api.powerbi.com/v1.0/myorg/W' }), 'both given');
  asks(conn({ operation: 'Connect', dataSource: 'localhost.example.com' }));
  asks(conn({ operation: 'Connect', connectionString: 'Data Source=powerbi://api.powerbi.com/v1.0/myorg/W;Application Name=localhost' }));
  for (const r of [{ operation: 'ConnectFolder', folderPath: 'C:/x' }, { operation: 'Connect', dataSource: 'localhost:51234' }, { operation: 'Connect', connectionString: 'Provider=MSOLAP;Data Source=localhost:51234;' }, { operation: 'Connect', dataSource: '127.0.0.1:51234' }, { operation: 'ListLocalInstances' }])
    assert.equal(conn(r), null, JSON.stringify(r));
  asks(workspaceWrite(`${MODEL}database_operations`, { request: { operation: 'DeployToFabric' } }));
  assert.equal(workspaceWrite(`${MODEL}database_operations`, { request: { operation: 'ExportTMDL' } }), null);
  assert.equal(workspaceWrite(`${MODEL}measure_operations`, { request: { operation: 'Create' } }), null);
});

test('shell: writes to Power BI or Fabric ask', () => {
  for (const c of [
    'fab deploy --config c.yml', 'fab import W.Workspace/R.Report -i ./R.Report', 'cd x && fab rm W.Workspace/R.Report -f', 'fab api -X post workspaces', 'fab.exe set a.Report -q x -i y',
    "fab -c 'rm W.Workspace/R.Report -f'",
    'fab --profile prod deploy --config c.yml', 'fab --debug rm W.Workspace/R.Report -f',
    "python -c \"import requests; requests.post('https://api.fabric.microsoft.com/v1/x')\"", "node -e \"fetch('https://api.powerbi.com/v1.0/x', { method: 'PATCH' })\"",
    'az rest --method post --url https://api.fabric.microsoft.com/v1/workspaces', 'az rest -m PATCH -u https://api.powerbi.com/v1.0/myorg/x', 'az rest --method=delete --uri https://api.fabric.microsoft.com/v1/x',
    'az rest --url https://api.powerbi.com/v1.0/myorg/x --body @b.json',
    'Invoke-RestMethod -Method Post -Uri https://api.powerbi.com/v1.0/myorg/imports', 'irm https://api.fabric.microsoft.com/v1/x -Method:Delete',
    'curl -X POST https://api.fabric.microsoft.com/v1/x', 'curl -XPATCH https://api.powerbi.com/v1.0/x', 'curl --request PUT https://api.powerbi.com/x', "curl -d '{}' https://api.powerbi.com/v1.0/x",
    'az rest --method post \\\n  --url https://api.fabric.microsoft.com/v1/x',
    'Publish-PowerBIReport -Path r.pbix -WorkspaceId x', 'New-PowerBIReport -Path r.pbix', 'Invoke-PowerBIRestMethod -Url x -Method Post',
  ]) asks(sh(c), c);
  asks(workspaceWrite('PowerShell', { command: 'fab deploy' }));
});

test('shell: reads and unrelated commands pass', () => {
  for (const c of [
    'fab ls', 'fab ls W.Workspace -l', 'fab get W.Workspace/R.Report', 'fab export W.Workspace/R.Report -o ./out', 'fab auth status', 'fab --version', 'fab --debug ls', "python -c \"import requests; requests.get('https://api.powerbi.com/v1.0/x')\"", 'fab api workspaces',
    'az rest --method get --url https://api.fabric.microsoft.com/v1/workspaces', 'az rest --url https://api.powerbi.com/v1.0/myorg/groups', 'az rest --method post --url https://graph.microsoft.com/v1.0/x',
    'curl https://api.powerbi.com/v1.0/myorg/groups', 'Invoke-RestMethod https://api.powerbi.com/v1.0/myorg/groups',
    'npm run build', 'git commit -m "fabric notes"', 'grep -rn fab src', 'cat fab/deploy.md', '',
  ]) assert.equal(sh(c), null, c);
  assert.equal(workspaceWrite('Read', { file_path: 'x' }), null);
});

const HOOK = fileURLToPath(new URL('../hooks/pre-tool.js', import.meta.url));
const run = (input) => spawnSync(process.execPath, [HOOK], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8' });
const decision = (r) => JSON.parse(r.stdout).hookSpecificOutput;

test('hook asks in a workspace, is silent outside, and asks when it cannot read the call', () => {
  const d = mkdtempSync(join(tmpdir(), 'pbi-g-')); initWorkspace(d, { name: 'T' });
  const write = { tool_name: `${FABRIC}core_delete-item`, tool_input: {} };
  const r = run({ cwd: d, ...write });
  assert.equal(r.status, 0);
  assert.equal(decision(r).hookEventName, 'PreToolUse');
  assert.equal(decision(r).permissionDecision, 'ask');
  assert.match(decision(r).permissionDecisionReason, /getPbiWright/);
  assert.equal(run({ cwd: d, tool_name: `${FABRIC}core_list-items`, tool_input: {} }).stdout, '');
  assert.equal(run({ cwd: mkdtempSync(join(tmpdir(), 'pbi-gb-')), ...write }).stdout, '');
  for (const bad of ['not json', '', '[]', { cwd: d }, { cwd: d, tool_name: 'Bash' }, { cwd: d, tool_name: 'Bash', tool_input: { command: 5 } }, write]) {
    const b = run(bad);
    assert.equal(b.status, 0); assert.equal(decision(b).permissionDecision, 'ask', JSON.stringify(bad));
  }
});

test('hooks.json runs the guard for the tools it covers', () => {
  const [entry] = JSON.parse(readFileSync(new URL('../hooks/hooks.json', import.meta.url), 'utf8')).hooks.PreToolUse;
  assert.match(entry.hooks[0].command, /pre-tool\.js/);
  const re = new RegExp(entry.matcher);
  for (const t of ['Bash', 'PowerShell', 'Monitor', `${FABRIC}core_delete-item`, 'mcp__fabric__core_delete-item', `${MODEL}connection_operations`, `${MODEL}database_operations`]) assert.match(t, re);
  for (const t of ['Read', 'Edit', 'BashOutput', `${MODEL}measure_operations`]) assert.doesNotMatch(t, re);
});
