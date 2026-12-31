# getPbiWright Foundation Implementation Plan (plan 1 of 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A cloneable, installable repo that gives every supported agent the lean Power BI mode, creates a private workspace + self-improving KB, and in Claude Code adds commands, hooks and a status line.

**Architecture:** One Node ESM package (`getpbiwright`, bin `pbi`). Pure logic lives in `cli/lib/*.js` and is shared by the CLI, the Claude hooks and the adapter build. A single rules file `rules/getpbiwright.md` is rendered into every agent's format; a test fails on drift. All client data stays in the user's workspace folder, never in the package.

**Tech Stack:** Node ≥ 22, ESM, `node:test` + `node:assert/strict`, zero runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-17-getpbiwright-design.md`

**Later plans:** plan 2 = TMDL parser, `pbi audit`, `examples/`, `patterns/`, `/pbi-audit`. Plan 3 = `pbi db`, `pbi edit`, `pbi shot`.

## Global Constraints

- Node `>=22` (`"engines": {"node": ">=22"}`); no runtime dependencies; plain ESM, no build step.
- Windows first-class: every path via `node:path`; tests must pass on Windows (PowerShell and Git Bash) and Linux.
- Package/repo name `getpbiwright`; product name "getPbiWright"; CLI command `pbi`; display line "getPbiWright, by getDataWright: lean agent mode for Power BI".
- Nothing the tools write about a user's data goes anywhere except the user's workspace folder.
- Files written as UTF-8 without BOM, LF line endings.
- MCP launch, exactly:
  - `powerbi-modeling`: `npx -y @microsoft/powerbi-modeling-mcp@latest --start`
  - `fabric`: `npx -y @microsoft/fabric-mcp@latest server start --mode all`
- Mode levels: `lite`, `full` (default), `strict`, `off`.
- Fact types: `column-meaning`, `use-this-source`, `measure`, `gotcha`, `rule`, `decision`.
- License MIT. README credits "inspired by Ponytail (Dietrich Gebert)". No file copied from Ponytail.
- Hooks must never break a session: any error → exit 0 with no output.

## Review Focus

1. **Names with spaces and `&`** ("Stock Capacity & Coverage Dashboard"): `pbi new` must create the folder with the exact name and a sane fact slug. Test in Task 2 and Task 3.
2. **CRLF files** (Git autocrlf, Desktop edits): frontmatter parsing must accept `\r\n`. Test in Task 3.
3. **Hooks run outside any workspace or with junk stdin:** they must exit 0 and print nothing. Test in Task 6.
4. **Existing user config on install** (`.cursor/mcp.json` with other servers, an existing `AGENTS.md`): merge, never overwrite; re-running install changes nothing. Test in Task 7.
5. **BOM-prefixed JSON** (PowerShell `Out-File` writes a BOM): reading `pbi-workspace.json` or an MCP config with a BOM must work. Test in Task 2 and Task 7.

---

### Task 1: Repo scaffold and CLI dispatcher

**Files:**
- Create: `package.json`, `.gitignore`, `LICENSE`, `cli/pbi.js`, `cli/lib/fsutil.js`
- Test: `tests/cli.test.js`

**Interfaces:**
- Produces:
  - `cli/pbi.js`: `#!/usr/bin/env node`; `main(argv: string[]): Promise<number>` (exit code), dispatches `argv[0]` to `cli/commands/<name>.js` default export `run(args: string[], ctx: {cwd: string, out: (s)=>void, err: (s)=>void}): Promise<number>`.
  - `cli/lib/fsutil.js`: `readText(p): string` (strips BOM, returns `''` if missing), `readJson(p): object|null` (BOM-safe, `null` if missing), `writeText(p, s): void` (mkdir -p, UTF-8 no BOM, normalises to LF), `writeJson(p, obj): void` (2-space, trailing newline).

- [ ] **Step 1:** `git init` in the repo root; `.gitignore`: `node_modules/`, `.getpbiwright/`, `*.log`. `LICENSE`: MIT, "Copyright (c) 2026 getDataWright".
- [ ] **Step 2:** `package.json`: `name "getpbiwright"`, `version "0.1.0"`, `type "module"`, `bin {"pbi": "cli/pbi.js"}`, `engines {"node": ">=22"}`, `scripts {"test": "node --test tests/", "build:rules": "node scripts/build-rules.js"}`, `files ["cli/","hooks/","rules/","skills/","templates/","adapters/","commands/",".claude-plugin/","gemini-extension.json","LICENSE","README.md","INSTALL.md"]`.
- [ ] **Step 3: Write failing tests** in `tests/cli.test.js`:
  - `pbi --version` → exit 0, output equals `package.json` version.
  - `pbi help` → exit 0, output contains `init`, `new`, `kb`, `install`, `doctor`.
  - `pbi nope` → exit 2, err contains `unknown command: nope`.
  - `readJson` on a file starting with `\uFEFF{"a":1}` → `{a:1}`.
- [ ] **Step 4:** Run `npm test`; expect FAIL (missing modules).
- [ ] **Step 5:** Implement `cli/pbi.js` and `cli/lib/fsutil.js`. `main` is exported and only auto-runs when `import.meta.url` is the entry script.
- [ ] **Step 6:** Run `npm test`; expect PASS.
- [ ] **Step 7:** Commit `feat: scaffold getpbiwright package and pbi dispatcher`.

### Task 2: Workspace and project scaffolding (`pbi init`, `pbi new`)

**Files:**
- Create: `cli/lib/workspace.js`, `cli/commands/init.js`, `cli/commands/new.js`, `templates/workspace/**`
- Test: `tests/workspace.test.js`

**Interfaces:**
- Consumes: `fsutil` (Task 1).
- Produces (`cli/lib/workspace.js`):
  - `MARKER = 'pbi-workspace.json'`
  - `findWorkspace(startDir: string): string|null`: walks up to the filesystem root; returns the dir that contains `MARKER`.
  - `readSettings(root): {name: string, level: 'lite'|'full'|'strict'|'off', db: {connectionEnv: string}|null}` (defaults: `level 'full'`, `db null`).
  - `initWorkspace(dir: string, {name: string}): {created: string[]}`: copies `templates/workspace/` into `dir` and never overwrites an existing file (reports it skipped).
  - `newProject(root: string, name: string): string`: copies `templates/workspace/projects/_template/` to `projects/<name>/` and returns that path; throws `Error('project exists: <name>')` if present; throws on `/ \ : * ? " < > |` in the name.

Template content (`templates/workspace/`), exactly the spec 5.2 tree:
`pbi-workspace.json` (`{"name": "{{name}}", "level": "full", "db": null}`), `AGENTS.md` and `CLAUDE.md` (both: read `kb/INDEX.md` first, search `kb/` and the model before creating any table/column/query/measure, record findings with `pbi kb add`, project state in `projects/<P>/NOTES.md`), `kb/INDEX.md` (empty-state text), `kb/facts/.gitkeep`, `kb/schema/.gitkeep`, `projects/_template/{NOTES.md, model/.gitkeep, report/.gitkeep, requirements/.gitkeep, sql/.gitkeep}`, `theme/.gitkeep`, `_archive/.gitkeep`, `.gitignore` (`.getpbiwright/`, `*.abf`, `.pbi/cache.abf`, `localSettings.json`). `NOTES.md` headings: `## State`, `## Decisions`, `## Open items`, `## Next step`. `{{name}}` is replaced in `pbi-workspace.json`, `AGENTS.md` and `CLAUDE.md` only.

- [ ] **Step 1: Write failing tests:**
  - `initWorkspace(tmp, {name:'Acme'})` creates `pbi-workspace.json` with `name "Acme"` and every template path; a second call returns `created: []` and leaves an edited `AGENTS.md` unchanged.
  - `findWorkspace(<tmp>/projects/X/model)` → `tmp`; `findWorkspace(os.tmpdir())` with no marker → `null`.
  - `newProject(tmp, 'Stock Capacity & Coverage Dashboard')` creates that exact folder containing `NOTES.md`; a second call throws `project exists`; `newProject(tmp, 'a/b')` throws.
  - `readSettings` works on a BOM-prefixed `pbi-workspace.json`.
  - CLI: `pbi init --name Acme` in an empty tmp dir → exit 0; `pbi new "Sales"` outside a workspace → exit 1, err `not in a getPbiWright workspace (run pbi init)`.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement `workspace.js`, the template files and the two commands (`init` takes `--name`, default = basename of cwd).
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Commit `feat: workspace init and project scaffolding`.

### Task 3: Knowledge base (`pbi kb add|find|index|stale|touch`)

**Files:**
- Create: `cli/lib/kb.js`, `cli/commands/kb.js`
- Test: `tests/kb.test.js`

**Interfaces:**
- Consumes: `fsutil`, `findWorkspace` (Tasks 1–2).
- Produces (`cli/lib/kb.js`):
  - `FACT_TYPES` (the 6 types in Global Constraints)
  - `parseFact(text: string): {meta: Record<string,string>, body: string}`: frontmatter between `---` lines, `key: value`, CRLF-safe; strips a trailing `# comment` from values.
  - `slugify(s: string): string`: lowercase; runs of non `[a-z0-9]` → `-`; trimmed; max 60 chars.
  - `listFacts(root): Array<{file: string, meta, body}>` (from `kb/facts/*.md`)
  - `addFact(root, {type, subject, body, source, project?, date?}): {status: 'created'|'exists', file: string}`: rejects unknown `type` (throws); `exists` when a fact has the same `type` and case-insensitive `subject`; filename `<date>-<slugify(subject)>-<type>.md`; `date` defaults to today `YYYY-MM-DD`; writes frontmatter in the order `type, subject, source, project, verified`.
  - `touchFact(file, date?): void`: sets `verified`.
  - `buildIndex(root): string`: writes `kb/INDEX.md` grouped by `## <type>` (types in FACT_TYPES order), one line per fact: `- <subject>: <first body line> (facts/<file>)`; also a header line `<N> facts · <M> schema objects`. Returns the text.
  - `findFacts(root, term): string[]`: case-insensitive match over INDEX lines and `kb/schema/*.md` lines; returns matching lines prefixed by their relative file.
  - `staleFacts(root): string[]`: if `kb/schema/` has no `.md` files → `[]`. Otherwise, for facts whose subject is `Object.Column` or `Object`: stale when `kb/schema/<Object>.md` is missing (case-insensitive) or, for `Object.Column`, has no line `- <Column> ` (the format plan 3 writes: `- Column (type)`). Returns fact file names.
  - `promoteDraft(root, file): string`: returns a scrubbed Markdown draft for a public pattern (never writes or sends anything): each dot-separated segment of the subject → `<Table>` / `<Column>`, `project` value and workspace `name` → `<Project>` / `<Client>`, runs of ≥ 3 digits → `<n>`, all case-insensitive across the body; drops `source`, `project` and `verified`; ends with `<!-- review before opening a PR: scrubbing is best-effort -->`.
- CLI: `pbi kb add --type T --subject S --source SRC [--project P] -- <body text>`: prints `created <file>` (exit 0) or `exists <file>; run: pbi kb touch <file>` (exit 0); `addFact` always calls `buildIndex` afterwards. Other forms: `pbi kb find <term>`, `pbi kb index`, `pbi kb stale`, `pbi kb touch <file>`, `pbi kb promote <file>` (prints the draft).

- [ ] **Step 1: Write failing tests:**
  - `addFact(ws, {type:'use-this-source', subject:'vw_Opportunity.StageName', source:'query sql/stage.sql', body:'Use the view; the raw table keeps stale stages.', date:'2026-12-17'})` → created `kb/facts/2026-12-17-vw-opportunity-stagename-use-this-source.md`; the same call with subject `VW_OPPORTUNITY.stagename` → `exists`.
  - `addFact` with `type:'misc'` throws.
  - `parseFact('---\r\ntype: gotcha\r\nsubject: X # note\r\n---\r\nbody\r\n')` → `meta.type === 'gotcha'`, `meta.subject === 'X'`, `body === 'body'`.
  - `slugify('Stock Capacity & Coverage')` → `stock-capacity-coverage`.
  - After two facts, `kb/INDEX.md` contains `## use-this-source` before `## gotcha` and the line `- vw_Opportunity.StageName: Use the view; the raw table keeps stale stages. (facts/2026-12-17-vw-opportunity-stagename-use-this-source.md)`.
  - `findFacts(ws, 'stagename')` returns 1 line.
  - `staleFacts`: empty schema → `[]`; with `kb/schema/vw_Opportunity.md` containing `- Stage (string)` → that fact is stale; with `- StageName (string)` → not stale.
  - `promoteDraft` on that fact, in workspace `Acme` with `project: Regional Performance` and body `vw_Opportunity has 12345 rows for Acme`: the output contains none of `vw_Opportunity`, `StageName`, `Acme`, `Regional Performance`, `12345`, and contains `<Table>` and `<n>`.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement `kb.js` and the `kb` command.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Commit `feat: self-improving workspace knowledge base`.

### Task 4: Rules source, skills and per-agent adapters

**Files:**
- Create: `rules/getpbiwright.md`, `skills/{pbi,pbi-prompt,pbi-save,pbi-wrap,pbi-init,pbi-new,pbi-doctor}/SKILL.md`, `cli/lib/agents.js`, `scripts/build-rules.js`, generated `adapters/**`, `commands/*.toml`, `.opencode/command/*.md`, `gemini-extension.json`
- Test: `tests/rules.test.js`

**Interfaces:**
- Produces (`cli/lib/agents.js`):
  - `AGENTS: Record<string, {label: string, verified: boolean, rulesPath: string|null, rulesMode: 'file'|'block', wrap: (rules: string) => string, mcp: {path: string, key: 'mcpServers'|'servers'}|null}>` for exactly: `claude` (verified, rulesPath null, mcp null; covered by the plugin), `codex` (verified, `AGENTS.md`, block, mcp null: print TOML), `cursor` (verified, `.cursor/rules/getpbiwright.mdc`, file, `.cursor/mcp.json` `mcpServers`), `copilot` (verified, `.github/copilot-instructions.md`, block, `.vscode/mcp.json` `servers`), `gemini` (verified, `GEMINI.md`, block, `.gemini/settings.json` `mcpServers`), `windsurf` (`.windsurf/rules/getpbiwright.md`, file, null), `kiro` (`.kiro/steering/getpbiwright.md`, file, `.kiro/settings/mcp.json` `mcpServers`), `cline` (`.clinerules/getpbiwright.md`, file, null), `opencode` (`AGENTS.md`, block, null), `qoder` (`.qoder/rules/getpbiwright.md`, file, null).
  - `cursor.wrap` prepends `---\ndescription: getPbiWright lean Power BI mode\nalwaysApply: true\n---\n\n`; `block` mode wraps in `<!-- getpbiwright:start -->\n…\n<!-- getpbiwright:end -->`; the others are identity.
  - `MCP_SERVERS: {'powerbi-modeling': {command:'npx', args:[…]}, fabric: {command:'npx', args:[…]}}` with the exact args from Global Constraints.
  - `renderAdapter(agentId, rulesText): string`
- `scripts/build-rules.js`: `buildAll(repoRoot): string[]` writes `adapters/<agentId>/<rulesPath>` for every agent with a `rulesPath`; writes `commands/<skill>.toml` (`description = "<skill description>"`, `prompt = """<SKILL.md body>"""`) and `.opencode/command/<skill>.md` from each skill; writes `gemini-extension.json` `{name:'getpbiwright', version:<pkg version>, contextFileName:'GEMINI.md', mcpServers: MCP_SERVERS}` and `adapters/gemini/GEMINI.md`. `checkDrift(repoRoot): string[]` returns the paths whose on-disk content differs from what `buildAll` would write.

Content of `rules/getpbiwright.md`: the 6 ordered rules and 3 levels from spec 5.4, verbatim in meaning; the KB contract (read `kb/INDEX.md` first; `pbi kb find` before creating a table/column/query/measure; `pbi kb add` when you learn something; client facts only in the workspace `kb/`); the phrases "save state" → update `projects/<P>/NOTES.md`, "wrap up" → save state + record findings + append 3 lines to `projects/<P>/LOG.md`; and "never cut" from spec rule 6. Keep it ≤ 80 lines.

Skills (each SKILL.md has `name` + `description` frontmatter; bodies are instructions to the agent):
- `pbi`: set the level by running `pbi mode <level>` (Task 6); restates the rules.
- `pbi-prompt`: output exactly these sections: `Goal`, `Targets`, `Data fields`, `Steps` (numbered), `Done`, `Ask me first`. Before writing it, run `pbi kb find` for each noun that might be a table/column/measure and read the open project's model folder names. Never ask which platform (it's Power BI). A probable typo becomes an `Ask me first` question (example: "chat" → "chart or the Q&A visual?"). If an existing measure covers a step, the step says "reuse `[Measure]`". End with: `Reply "go" to run it, or edit it.` Do nothing else until the user replies.
- `pbi-save`: rewrite `## State`, `## Decisions`, `## Open items`, `## Next step` in `projects/<P>/NOTES.md` (the project = the folder under `projects/` the session worked in; ask if there are several).
- `pbi-wrap`: `pbi-save`; list findings not in the KB (run `pbi kb find` for each), `pbi kb add` each one; append `YYYY-MM-DD: <3 lines>` to `projects/<P>/LOG.md`; reply with one summary line + next action.
- `pbi-init`, `pbi-new`, `pbi-doctor`: run the matching CLI command and explain its output.

- [ ] **Step 1: Write failing tests:**
  - `checkDrift(repoRoot)` → `[]` (generated files are committed and current).
  - `renderAdapter('cursor', 'X')` starts with `---\ndescription: getPbiWright lean Power BI mode\nalwaysApply: true\n---`.
  - Every `skills/*/SKILL.md` has `name` equal to its folder name and a non-empty `description`.
  - `MCP_SERVERS.fabric.args` deep-equals `['-y','@microsoft/fabric-mcp@latest','server','start','--mode','all']`.
  - `rules/getpbiwright.md` has ≤ 80 lines and contains `pbi kb find` and `pbi kb add`.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Write the rules, skills, `agents.js`, `build-rules.js`; run `npm run build:rules`.
- [ ] **Step 4:** Run `npm test`; expect PASS.
- [ ] **Step 5:** Commit `feat: rules source, skills and per-agent adapters`.

### Task 5: Claude Code plugin manifest and marketplace

**Files:**
- Create: `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`
- Test: `tests/plugin.test.js`

**Interfaces:**
- Consumes: `skills/` (Task 4), `hooks/hooks.json` (Task 6; the test runs once Task 6 exists, so add the hooks assertion there).
- Produces: `plugin.json` `{name:'getpbiwright', version:<pkg version>, description:<display line>, license:'MIT', skills:['./skills/…' for each], hooks:'./hooks/hooks.json', mcpServers: MCP_SERVERS}`. `marketplace.json` `{name:'getpbiwright', owner:{name:'getDataWright'}, plugins:[{name:'getpbiwright', source:'./'}, {name:'powerbi-authoring', source:{source:'github', repo:'microsoft/skills-for-fabric', path:'plugins/powerbi-authoring'}}]}`. Verify the exact `source` object shape for a subdirectory of an external GitHub repo against the current Claude Code marketplace docs before writing it, and copy the documented shape.

- [ ] **Step 1: Write failing tests:** `plugin.json.version === package.json.version`; every `skills` entry exists on disk; `plugin.json.mcpServers` deep-equals `MCP_SERVERS`; `marketplace.json` lists `getpbiwright` and `powerbi-authoring`.
- [ ] **Step 2:** Run; expect FAIL. **Step 3:** Write the manifests. **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Manual check: `claude plugin validate .` (or `/plugin marketplace add <path>` in a scratch session) succeeds. Paste the output into the commit body.
- [ ] **Step 6:** Commit `feat: Claude Code plugin and marketplace with Microsoft powerbi-authoring`.

### Task 6: Claude hooks, mode state and status line

**Files:**
- Create: `cli/lib/state.js`, `cli/commands/mode.js`, `hooks/session-start.js`, `hooks/prompt-submit.js`, `hooks/stop.js`, `hooks/statusline.js`, `hooks/hooks.json`
- Test: `tests/hooks.test.js`

**Interfaces:**
- Consumes: `findWorkspace`, `readSettings` (Task 2); `listFacts`, `buildIndex` (Task 3).
- Produces:
  - `cli/lib/state.js`: state file `<ws>/.getpbiwright/state.json`: `{level, sessions: {[sessionId]: {startedMs: number, nudged: boolean}}}`. `getLevel(root)` (state, else settings, else `'full'`), `setLevel(root, level)`, `startSession(root, id, nowMs)`, `getSession(root, id)`, `markNudged(root, id)`. Keep at most 20 sessions (drop oldest).
  - `pbi mode [lite|full|strict|off]`: sets/prints the level (exit 2 on another value).
  - Each hook reads JSON from stdin (`session_id`, `cwd`, `prompt`, `transcript_path`, `stop_hook_active`), wraps everything in try/catch → exit 0 silently on any error, and does nothing when `findWorkspace(cwd)` is null or the level is `off` (except `prompt-submit` mode switches).
  - `session-start.js`: `startSession`; prints `{hookSpecificOutput:{hookEventName:'SessionStart', additionalContext}}` where additionalContext = the full `rules/getpbiwright.md` + `Level: <level>. KB: <N> facts. Read kb/INDEX.md before building.`
  - `prompt-submit.js`: (a) mode switch: a prompt matching `/^\s*\/?(getpbiwright:)?pbi(\s+(lite|full|strict|off))?\s*$/i` sets the level, and so do the phrases `stop pbi` / `normal mode` (→ `off`); (b) KB recall: `recallLines(root, prompt): string[]` = INDEX fact lines whose subject, or the subject's last `.` segment when ≥ 4 chars, occurs case-insensitively as a whole word in the prompt; max 10; when non-empty, output additionalContext `KB matches:\n<lines>`.
  - `stop.js`: when `stop_hook_active` is true or the session is already nudged → exit 0. Scan `transcript_path` (JSONL) for tool calls: `sawWork` = a Bash command matching `/\bpbi\s+db\b/` or an Edit/Write whose `file_path` ends in `.tmdl`; `sawFact` = a Bash command matching `/\bpbi\s+kb\s+add\b/` or a Write under `kb/facts/`. If `sawWork && !sawFact`: `markNudged`, print `{decision:'block', reason:'getPbiWright: this session ran SQL or changed the model but recorded no findings. Run /pbi-wrap, or reply "none" if there is nothing new.'}`.
  - `statusline.js`: prints `pbi <level> · KB <N> · +<k> this session` (k = facts with mtime ≥ session `startedMs`); prints nothing outside a workspace.
  - `hooks/hooks.json`: SessionStart, UserPromptSubmit and Stop each run `node "${CLAUDE_PLUGIN_ROOT}/hooks/<file>.js"`. The status line is documented in INSTALL.md (a user setting, not a plugin field).

- [ ] **Step 1: Write failing tests** (spawn each hook with `child_process.spawnSync('node', [hook], {input})`):
  - every hook with stdin `not json` → exit 0, empty stdout; with `{cwd: <dir without workspace>}` → exit 0, empty stdout.
  - `prompt-submit` with prompt `/pbi strict` → `getLevel` is `strict`; with `stop pbi` → `off`.
  - with fact subject `vw_Opportunity.StageName`: the prompt `why is StageName blank` → output contains `KB matches:` and the fact line; the prompt `stage report` → empty output.
  - `stop` with a transcript containing a Bash `pbi db query …` call and no fact → stdout has `"decision":"block"`; a second run of the same session → empty; a transcript that also contains `pbi kb add` → empty.
  - `session-start` output's additionalContext contains `Level: full`.
  - `pbi mode bogus` → exit 2.
- [ ] **Step 2:** Run; expect FAIL. **Step 3:** Implement. **Step 4:** Run; expect PASS. Add the `plugin.json.hooks` file-exists assertion to `tests/plugin.test.js`.
- [ ] **Step 5:** Manual check in a real Claude Code session inside a `pbi init` workspace: start → context mentions the level; `/pbi lite` → status line shows `pbi lite`. Note the result in the commit body.
- [ ] **Step 6:** Commit `feat: Claude hooks for mode, KB recall, capture nudge and status line`.

### Task 7: `pbi install --agent` and `pbi doctor`

**Files:**
- Create: `cli/lib/install.js`, `cli/commands/install.js`, `cli/lib/doctor.js`, `cli/commands/doctor.js`
- Test: `tests/install.test.js`, `tests/doctor.test.js`

**Interfaces:**
- Consumes: `AGENTS`, `MCP_SERVERS`, `renderAdapter` (Task 4); `fsutil`; `findWorkspace`.
- Produces:
  - `installAgent(root, agentId): {written: string[], printed: string}`: `file` mode writes the rendered file (overwrite is fine; we own it); `block` mode replaces the text between the markers, or appends the block (preceded by a blank line) when no markers exist; MCP: `readJson` (BOM-safe) the config, set `<key>['powerbi-modeling']` and `<key>.fabric` (for `servers` add `type:'stdio'`), keep every other key, `writeJson`. Agents with `mcp: null` get `printed` = the MCP snippet in that agent's format (Codex: TOML `[mcp_servers.powerbi-modeling]` blocks) plus where to paste it. `claude` → `printed` = the two `/plugin` commands from spec 5.1. Unknown agent → throws, listing the valid ids.
  - CLI `pbi install --agent <id>` (requires a workspace; `--agent all` = every non-claude agent).
  - `doctor(opts: {exec: (cmd: string) => string|null, root: string|null, home: string}): Array<{check: string, status: 'ok'|'warn'|'fail', detail: string}>`: Node ≥ 22 (fail below); getpbiwright installed vs `npm view getpbiwright version`; latest of both MCP packages (`@latest` means auto-update, so `ok` with the version, `warn` "offline: will update on next online launch" when exec returns null); workspace found (warn if not); Claude: `powerbi-authoring` present under `<home>/.claude/plugins` (warn if not, with the install command). CLI prints one line per check; exit 1 if any `fail`.

- [ ] **Step 1: Write failing tests:**
  - with an existing `.cursor/mcp.json` `{"mcpServers":{"other":{"command":"x"}}}` (BOM-prefixed), `installAgent(ws,'cursor')` keeps `other` and adds both servers; running it twice gives byte-identical files.
  - with `AGENTS.md` containing user text, `installAgent(ws,'codex')` keeps the user text, adds exactly one marker block, and a second run still has exactly one block; `printed` contains `[mcp_servers.powerbi-modeling]`.
  - `installAgent(ws,'copilot')` writes `.vscode/mcp.json` with `servers.fabric.type === 'stdio'`.
  - `installAgent(ws,'nope')` throws, and the message contains `cursor`.
  - `doctor` with `exec` returning `null` → no `fail` and MCP checks are `warn`; with Node version `v20.1.0` injected via `opts.nodeVersion` → the Node check is `fail`.
- [ ] **Step 2:** Run; expect FAIL. **Step 3:** Implement. **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Manual check: in a scratch workspace, `pbi install --agent cursor`, open it in Cursor, and confirm both MCP servers list as connected. Note the result in the commit body.
- [ ] **Step 6:** Commit `feat: multi-agent install and doctor`.

### Task 8: Client-data guard, README and INSTALL

**Files:**
- Create: `tests/no-client-data.test.js`, `README.md`, `INSTALL.md`, `.github/workflows/test.yml`

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Write the test:** if env `GETPBIWRIGHT_DENYLIST` points to a file (one term per line, kept outside the repo), walk every git-tracked file (`git ls-files`) and fail when any term occurs case-insensitively, listing `file: term`. If the env var is unset, skip with the reason `GETPBIWRIGHT_DENYLIST not set`.
- [ ] **Step 2:** Run it with a denylist built from the client's terms (client name, database/server names, distinctive table and view names); expect PASS.
- [ ] **Step 3:** Write `README.md`: the display line; the problem in 4 bullets (spec section 1); a 30-second install per agent tier; the workspace tree; the KB in 5 lines; the command table; "inspired by Ponytail (Dietrich Gebert)"; a link to getdatawright.com. Write `INSTALL.md`: per-agent steps from `AGENTS`, with "verified" vs "generated, community-tested", the status line setting `{"statusLine": {"type": "command", "command": "node <plugin path>/hooks/statusline.js"}}`, and uninstall.
- [ ] **Step 4:** Write the CI workflow: matrix `windows-latest`, `ubuntu-latest` × Node `22`; runs `npm test` (the denylist test skips in CI).
- [ ] **Step 5:** Run `npm test`; expect PASS. Run `node cli/pbi.js help` from a fresh clone path.
- [ ] **Step 6:** Commit `docs: README, INSTALL, CI and client-data guard`.
