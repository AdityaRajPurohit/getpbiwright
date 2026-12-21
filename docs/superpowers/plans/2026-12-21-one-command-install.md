# One-command install and upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `npm i -g getpbiwright`, `pbi init`, `pbi install --agent claude` gives a working Claude setup, and `pbi update` repairs it after any npm upgrade, with doctor and session start naming problems and `pbi update` as the fix.

**Architecture:** All repair logic sits in the CLI (`cli/lib/claude-plugins.js`, `cli/lib/install.js`), driven through an injectable `run` for the `claude` CLI so tests stub it. `pbi install --agent claude` and the new `pbi update` share one function. Doctor and the session-start hook only read files (`~/.claude/plugins/installed_plugins.json`, `CLAUDE.md`).

**Tech Stack:** Node 22+ ESM, `node:test`, the `claude` CLI (`plugin marketplace add|update`, `plugin install|update|uninstall --scope`).

**Spec:** `docs/superpowers/specs/2026-12-21-one-command-install-design.md`

## Global Constraints

- Plugin id `getpbiwright@getpbiwright`; skills plugin `powerbi-authoring@getpbiwright`; marketplace `getpbiwright`, repo `AdityaRajPurohit/getpbiwright` (constants already in `cli/lib/agents.js` and `cli/lib/claude-plugins.js`).
- One plugin copy, **user scope**. Never touch another workspace's project/local copy.
- Success output of the Claude route ends with exactly: `Ready. Restart Claude Code.` Manual `/plugin` lines appear only on failure.
- Every doctor or session-start warning about the Claude setup names the fix `run pbi update`.
- Never edit a user-changed `.mcp.json` entry; keep everything in `CLAUDE.md` outside our markers.
- Version 0.3.3 in `package.json` and `.claude-plugin/plugin.json`; run `npm run build:rules` after rules/version edits.
- Test strings that mention `.tmdl` must be written with the Edit tool (the Power BI MCP guard blocks shell writes mentioning it).

## Review Focus

1. **No `claude` CLI on PATH** during `pbi update`: expect the manual lines and exit 1, with no files changed (CLAUDE.md block must stay, or the user loses the rules).
2. **Plugin install fails after the CLAUDE.md block exists**: the block must stay; only remove it after the plugin is confirmed installed.
3. **`installed_plugins.json` missing or with a BOM**: doctor and install treat it as "no copies", never throw.
4. **CLAUDE.md that is only our block**: removing it leaves an empty file, not a deleted one (other tools may expect it), and a second run changes nothing.
5. **Paths differing only in case or slash** (`E:\Ws` vs `e:/ws/`): a project copy for this workspace is still found (reuse `norm` in `claude-plugins.js`).

---

### Task 1: One user-scope plugin copy

**Files:**
- Modify: `cli/lib/claude-plugins.js` (`installMainPlugin`, new `mainPluginCopies`)
- Test: `tests/claude-plugins.test.js`

**Interfaces:**
- Produces: `mainPluginCopies(home: string, root: string|null) -> { user: string|null, here: {scope: 'project'|'local'}[] }` (user = installed version or null; here = copies registered for this workspace).
- Produces: `installMainPlugin(run, root, home) -> { ok: boolean, message: string }` (signature gains `home`; callers pass `ctx.home ?? homedir()`).

- [ ] **Step 1: Write failing tests**
  - `mainPluginCopies reads user and this-workspace copies`: fixture `installed_plugins.json` (with BOM) holding a user 0.3.1 entry, a project entry for `E:\\Ws`, a project entry for `D:\\other`; call with root `e:/ws/` → `{ user: '0.3.1', here: [{ scope: 'project' }] }`. Missing file → `{ user: null, here: [] }`.
  - `installMainPlugin updates an existing user copy and removes this workspace's project copy`: with that fixture, calls include `plugin marketplace update getpbiwright`, `plugin update getpbiwright@getpbiwright --scope user`, `plugin uninstall getpbiwright@getpbiwright --scope project` (cwd = root); no `plugin install getpbiwright@getpbiwright`.
  - `installMainPlugin installs at user scope when there is no copy`: calls include `plugin install getpbiwright@getpbiwright --scope user`; message matches `/installed getpbiwright@getpbiwright/`.
  - Replace the old test expecting `--scope project`.
- [ ] **Step 2: Run** `node tests/claude-plugins.test.js` → new tests FAIL.
- [ ] **Step 3: Implement** both functions; parse with the same BOM-safe read as `otherCopies`, compare paths with `norm`.
- [ ] **Step 4: Run** `node tests/claude-plugins.test.js` → PASS.
- [ ] **Step 5: Commit** `feat(install): keep one user-scope getpbiwright plugin copy`.

### Task 2: Remove doubles from the workspace, `pbi update`, clean output

**Files:**
- Modify: `cli/lib/install.js` (new `removeClaudeFiles`), `cli/commands/install.js`, `cli/pbi.js` (help line `update    repair the agent setup after npm i -g getpbiwright`)
- Create: `cli/commands/update.js`
- Modify: `.claude-plugin/plugin.json` (drop `powerbi-modeling` from `mcpServers`), `tests/plugin.test.js` (expect `{ fabric: MCP_SERVERS.fabric }`)
- Test: `tests/claude-plugins.test.js`, `tests/install.test.js`

**Interfaces:**
- Consumes: `installMainPlugin`, `mainPluginCopies` (Task 1); `installSkills`, `removeOtherCopies` (existing).
- Produces: `removeClaudeFiles(root: string) -> { written: string[] }` in `cli/lib/install.js`: strips the `<!-- getpbiwright:start -->…end -->` block from `CLAUDE.md` (file kept, even if empty) and deletes `fabric`/`powerbi-modeling` from `.mcp.json` only when deep-equal to `MCP_SERVERS` entries.
- Produces: `setupClaude(ctx, root) -> number` (exit code) in `cli/commands/install.js`, exported, used by both commands: plugin → skills → `removeClaudeFiles` → `Ready. Restart Claude Code.`

- [ ] **Step 1: Write failing tests**
  - `removeClaudeFiles keeps user text and changed entries`: CLAUDE.md = `# Mine\n\n<block>\n`, `.mcp.json` with our `fabric`, a changed `powerbi-modeling`, and `other` → CLAUDE.md `# Mine\n`, `.mcp.json` keys `['other', 'powerbi-modeling']`; second call `written` is `[]`. A CLAUDE.md that is only the block becomes an empty file that still exists.
  - `pbi install --agent claude prints Ready and no manual lines on success`: stub run all ok → out matches `/Ready\. Restart Claude Code\./`, not `/\/plugin marketplace add/`; CLAUDE.md block from an earlier `claude-md` install is gone.
  - `plugin failure keeps the CLAUDE.md block and prints the manual lines, exit 1`: stub `plugin install`/`update` status 1 → CLAUDE.md block still present, err matches `/\/plugin install getpbiwright@getpbiwright/`.
  - `pbi update with no claude CLI changes no files, exit 1` (Review Focus 1).
  - `pbi update in a claude-md workspace switches it to the plugin`: workspace with CLAUDE.md block → after update the block is gone and out has `Ready.`
  - `pbi update reinstalls stale rules for other agents`: write an old `.cursor/rules/getpbiwright.mdc` → after update it equals the fresh adapter.
  - `pbi update says when npm has a newer version`: ctx `exec` stub returning `9.9.9` for `npm view getpbiwright version` → out matches `/9\.9\.9 available: run npm i -g getpbiwright first/`.
- [ ] **Step 2: Run** `node tests/install.test.js; node tests/claude-plugins.test.js; node tests/plugin.test.js` → FAIL.
- [ ] **Step 3: Implement.** `pbi update` = version note (via `ctx.exec ?? execSync` wrapper like doctor), then `setupClaude` when the workspace uses Claude (a user/here plugin copy, our CLAUDE.md block, or our `.mcp.json` entries), then `installAgent` for each `staleRules(root)` agent other than `claude`/`claude-md`. `pbi install --agent claude` calls `setupClaude`; `installAgent(root, 'claude')` is no longer called on that route.
- [ ] **Step 4: Run** the three test files → PASS.
- [ ] **Step 5: Commit** `feat: pbi update; claude route removes doubled rules and servers`.

### Task 3: Doctor and session start name the problem

**Files:**
- Modify: `cli/lib/doctor.js` (new check `claude getpbiwright plugin`), `hooks/session-start.js`
- Test: `tests/doctor.test.js`, `tests/hooks.test.js`

**Interfaces:**
- Consumes: `mainPluginCopies` (Task 1); `PKG.version` in doctor.

- [ ] **Step 1: Write failing tests**
  - doctor, fixture home: no copy → warn `not installed; run pbi update`; user `0.3.1` with CLI `0.3.3` → warn matching `/0\.3\.1.*older than the CLI.*run pbi update/`; user + project copy here → warn `/installed twice.*run pbi update/`; user copy plus our CLAUDE.md block → warn `/rules loaded twice.*run pbi update/`; user copy at CLI version, no block → ok.
  - session-start: workspace with our CLAUDE.md block → additionalContext matches `/rules are loaded twice.*run pbi update/`; without block → no such line.
- [ ] **Step 2: Run** `node tests/doctor.test.js; node tests/hooks.test.js` → FAIL.
- [ ] **Step 3: Implement**; the check is skipped (ok, "not used") when no copy exists and the workspace has no Claude signals, so Codex-only users see no warning.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(doctor): check the getpbiwright plugin copy and doubled rules`.

### Task 4: Docs, version, release

**Files:**
- Modify: `README.md` (Install section: one Claude route + `pbi update` for upgrades; `claude-md` as fallback), `INSTALL.md` (same), `package.json` and `.claude-plugin/plugin.json` → `0.3.3`; run `npm run build:rules`.

- [ ] **Step 1:** Edit docs; bump versions; `npm run build:rules`.
- [ ] **Step 2: Run** the full suite `for t in tests/*.test.js; do node "$t" >/dev/null || echo FAIL $t; done` → no FAIL; denylist test with `GETPBIWRIGHT_DENYLIST` set → pass; `claude plugin validate .` → passed.
- [ ] **Step 3: Commit** `chore: 0.3.3 docs and version`, push, open PR, wait for CI, merge on the user's word.
- [ ] **Step 4:** The user runs `npm publish --access public`; verify `npm view getpbiwright version` = `0.3.3` and `npx getpbiwright@0.3.3 --version`.
- [ ] **Step 5: End-to-end check in `E:\TestGetPbiWrighht`:** `npm i -g getpbiwright`, `pbi update` → `Ready. Restart Claude Code.`; `pbi doctor` all ok; after restart the band shows **Save state**.
