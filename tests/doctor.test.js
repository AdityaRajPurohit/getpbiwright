import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setLevel } from '../cli/lib/state.js';
import { doctor } from '../cli/lib/doctor.js';
import { installAgent } from '../cli/lib/install.js';

const home = () => mkdtempSync(join(tmpdir(), 'pbi-home-'));

test('offline: no fail, mcp checks warn', () => {
  const r = doctor({ exec: () => null, root: null, home: home() });
  assert.ok(!r.some((c) => c.status === 'fail'));
  assert.equal(r.find((c) => c.check === 'powerbi-modeling MCP').status, 'warn');
  assert.equal(r.find((c) => c.check === 'fabric MCP').status, 'warn');
});

test('old node fails', () => {
  const r = doctor({ exec: () => null, root: null, home: home(), nodeVersion: 'v20.1.0' });
  assert.equal(r.find((c) => c.check === 'node').status, 'fail');
});

test('online ok and plugin detection', () => {
  const h = home();
  mkdirSync(join(h, '.claude/plugins'), { recursive: true });
  writeFileSync(join(h, '.claude/plugins/installed_plugins.json'), JSON.stringify({ plugins: { 'powerbi-authoring@x': [{ scope: 'user' }] } }));
  const r = doctor({ exec: () => '9.9.9', root: '/w', home: h });
  assert.equal(doctor({ exec: () => '0.0.1', root: '/w', home: h }).find((c) => c.check === 'getpbiwright').status, 'ok'); // npm can lag behind: never offer an older version
  const by = (n) => r.find((c) => c.check === n);
  assert.equal(by('fabric MCP').status, 'ok');
  assert.match(by('fabric MCP').detail, /9\.9\.9/);
  assert.equal(by('getpbiwright').status, 'warn');
  assert.equal(by('workspace').status, 'ok');
  assert.equal(by('claude powerbi-authoring').status, 'ok');
});

test('local data is ok when git output is null', () => {
  const r = doctor({ exec: () => null, root: '/w', home: home() });
  assert.equal(r.find((c) => c.check === 'local data').detail, 'not tracked by git');
});

test('local data is ok when git output is empty', () => {
  const r = doctor({ exec: () => '', root: '/w', home: home() });
  assert.equal(r.find((c) => c.check === 'local data').status, 'ok');
});

test('local data fails when git tracks a workspace file', () => {
  const r = doctor({ exec: () => '.getpbiwright/board.html\n', root: '/w', home: home() });
  const check = r.find((c) => c.check === 'local data');
  assert.equal(check.status, 'fail');
  assert.match(check.detail, /\.getpbiwright\/board\.html/);
});

test('local data check is absent without a workspace root', () => {
  const r = doctor({ exec: () => null, root: null, home: home() });
  assert.equal(r.some((c) => c.check === 'local data'), false);
});

test('exec that throws never throws', () => {
  const r = doctor({ exec: () => { throw new Error('boom'); }, root: null, home: home() });
  assert.equal(r.find((c) => c.check === 'fabric MCP').status, 'warn');
});

test('garbage npm output warns; no-arg call does not throw', () => {
  const r = doctor({ exec: () => 'npm WARN weird', root: null, home: home() });
  assert.match(r.find((c) => c.check === 'fabric MCP').detail, /unexpected output/);
  assert.ok(Array.isArray(doctor()));
});

test('state check: ok when readable/missing, warns when .corrupt exists or state unreadable', () => {
  const w = mkdtempSync(join(tmpdir(), 'pbi-w-'));
  const st = () => doctor({ exec: () => null, root: w, home: home() }).find((c) => c.check === 'state');
  assert.equal(st().status, 'ok');
  mkdirSync(join(w, '.getpbiwright'));
  writeFileSync(join(w, '.getpbiwright', 'state.json'), '{}');
  assert.equal(st().status, 'ok');
  writeFileSync(join(w, '.getpbiwright', 'state.json'), '{bad');
  assert.match(st().detail, /pbi mode <level>/);
  for (const junk of ['null', '[]', '42']) {
    writeFileSync(join(w, '.getpbiwright', 'state.json'), junk);
    assert.equal(st().status, 'warn', junk);
  }
  writeFileSync(join(w, '.getpbiwright', 'state.json'), '{}');
  writeFileSync(join(w, '.getpbiwright', 'state.json.corrupt'), 'x');
  assert.equal(st().status, 'warn'); // .corrupt and no level
  setLevel(w, 'lite');
  assert.equal(st().status, 'ok'); // level set again: warning clears
  assert.equal(doctor({ exec: () => null, root: null, home: home() }).some((c) => c.check === 'state'), false);
});

test('powerbi-authoring installed only for another project does not count', () => {
  const h = home();
  mkdirSync(join(h, '.claude/plugins'), { recursive: true });
  writeFileSync(join(h, '.claude/plugins/installed_plugins.json'), JSON.stringify({ plugins: {
    'powerbi-authoring@x': [{ scope: 'project', projectPath: 'E:\\Other\\proj' }],
  } }));
  const by = (root) => doctor({ exec: () => null, root, home: h }).find((c) => c.check === 'claude powerbi-authoring').status;
  assert.equal(by('D:\\Mine'), 'warn');
  assert.equal(by('e:/other/proj'), 'ok');
});

test('kb catalog check warns when a model has no catalog or a newer file, ok once cataloged', () => {
  const root = mkdtempSync(join(tmpdir(), 'pbi-doc-cat-'));
  try {
    const model = join(root, 'projects', 'P', 'model', 'M.SemanticModel');
    mkdirSync(join(model, 'definition'), { recursive: true });
    writeFileSync(join(model, 'definition', 'model.tmdl'), 'model Model\n');
    const check = () => doctor({ root, exec: () => null }).find((c) => c.check === 'kb catalog');
    assert.equal(check().status, 'warn');
    assert.match(check().detail, /M\.SemanticModel.*pbi kb catalog/);
    mkdirSync(join(root, 'kb', 'catalog'), { recursive: true });
    writeFileSync(join(root, 'kb', 'catalog', 'M.SemanticModel.md'), 'x\n');
    assert.equal(check().status, 'ok');
    const later = new Date(Date.now() + 60_000);
    utimesSync(join(model, 'definition', 'model.tmdl'), later, later);
    assert.equal(check().status, 'warn');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('kb catalog check ignores models under _archive', () => {
  const root = mkdtempSync(join(tmpdir(), 'pbi-doc-arch-'));
  try {
    const model = join(root, '_archive', 'Old', 'Old.SemanticModel');
    mkdirSync(join(model, 'definition'), { recursive: true });
    writeFileSync(join(model, 'definition', 'model.tmdl'), 'model Model\n');
    const c = doctor({ root, exec: () => null }).find((x) => x.check === 'kb catalog');
    assert.equal(c.status, 'ok');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// getpbiwright plugin copies as installed_plugins.json records them, and a workspace for the doctor to look at.
const pluginHome = (entries) => {
  const h = home();
  mkdirSync(join(h, '.claude', 'plugins'), { recursive: true });
  writeFileSync(join(h, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'getpbiwright@getpbiwright': entries } }));
  return h;
};
const plainWs = () => { const d = mkdtempSync(join(tmpdir(), 'pbi-ws-')); writeFileSync(join(d, 'pbi-workspace.json'), '{}'); return d; };
const pluginCheck = (h, root) => doctor({ exec: () => null, root, home: h }).find((c) => c.check === 'claude getpbiwright plugin');

test('doctor names getpbiwright plugin problems, each with run pbi update', async () => {
  const { version } = JSON.parse((await import('node:fs')).readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const d = plainWs();
  const block = '<!-- getpbiwright:start -->\nrules\n<!-- getpbiwright:end -->\n';
  writeFileSync(join(d, 'CLAUDE.md'), block);
  assert.match(pluginCheck(home(), d).detail, /not installed.*run pbi update/);
  rmSync(join(d, 'CLAUDE.md'));
  assert.equal(pluginCheck(home(), d).status, 'ok', 'no copy and no Claude signals: not used, no warning');
  assert.match(pluginCheck(pluginHome([{ scope: 'user', version: '0.0.1' }]), d).detail, /0\.0\.1.*older than the CLI.*run pbi update/);
  assert.match(pluginCheck(pluginHome([{ scope: 'user', version }, { scope: 'project', projectPath: d, version }]), d).detail, /installed twice.*run pbi update/);
  writeFileSync(join(d, 'CLAUDE.md'), block);
  assert.match(pluginCheck(pluginHome([{ scope: 'user', version }]), d).detail, /rules loaded twice.*run pbi update/);
  rmSync(join(d, 'CLAUDE.md'));
  const ok = pluginCheck(pluginHome([{ scope: 'user', version }]), d);
  assert.equal(ok.status, 'ok');
});

test('powerbi-authoring: no warning in a workspace set up only for another tool', () => {
  const row = (d, h = home()) => doctor({ exec: () => null, root: d, home: h }).find((c) => c.check === 'claude powerbi-authoring');
  for (const agent of ['codex', 'cursor']) { // one block-mode and one file-mode agent
    const d = plainWs();
    installAgent(d, agent);
    assert.equal(row(d).status, 'ok', agent);
    assert.match(row(d).detail, /only Claude Code uses it/);
    installAgent(d, 'claude-md');
    assert.equal(row(d).status, 'warn', `${agent} and Claude`);
  }
  // The plugin route can leave no trace in the workspace, so no signal at all still warns.
  const d = plainWs();
  assert.equal(row(d).status, 'warn');
  assert.equal(row(d, pluginHome([{ scope: 'user', version: '0.4.0' }])).status, 'warn');
  // An AGENTS.md without our block (every new workspace has one) is not a tool setup.
  writeFileSync(join(d, 'AGENTS.md'), '# my own notes\n');
  assert.equal(row(d).status, 'warn');
});
