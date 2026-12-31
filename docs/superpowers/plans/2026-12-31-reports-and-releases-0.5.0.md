# Reports and releases (0.5.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ask before any write to a Power BI workspace, handle several reports per project, and record, check and show what was published where.

**Architecture:** Two new libraries (`reports.js`, `release.js`) read project files; where a request is live is derived from release files and never written into requests. The board gets one more tab fed by the same data. The guard is a separate Claude Code hook.

**Tech Stack:** Node 22, ES modules, no dependencies, `node --test`.

**Spec:** docs/superpowers/specs/2026-12-31-reports-releases-publishing-design.md (0.5.0 part; 0.6.0 gets its own plan after the workspace test)

## Global Constraints

- Node 22+, no new dependencies, plain ESM JavaScript in `cli/` and `hooks/`.
- Without `projects/<P>/publish.json` the board, band and generated files are the same as before.
- Never add a key to `AUDIT_KEYS` in `cli/lib/req.js`: it breaks every existing chain.
- Recording a release never changes a REQ file. Setting `report` keeps `updated`, `version` and `change_state`.
- No credentials in `publish.json` or release files (`assertNoSecret`). No client names in the repo.
- Client copy: report names and publish dates only.
- States shown in words: Recorded, Verified, Changed outside, Failed, Unknown.

## Review Focus

- A project with only a `.pbix`: recording by hand works, `check` says what it cannot check. (Task 4)
- Same-named reports in `model/` and `report/`: one entry, from `report/`. (Task 2)
- A malformed `publish.json`: the board still opens and names the problem; nothing is overwritten. (Task 3)
- Finished work from before stages were set up: the baseline keeps it out of "waiting". (Task 4)
- A failed publish after a good one: the older release stays the live one. (Task 4)

---

### Task 1: Guard before workspace writes (Claude)

**Files:** Create `hooks/pre-tool.js`, `hooks/guard.js`; modify `hooks/hooks.json`; test `tests/guard.test.js`

**Interfaces:** Produces `workspaceWrite(tool: string, input: object): string | null` in `hooks/guard.js`: a plain reason, or null when the call only reads.

- [ ] Failing tests: Fabric reads (`core_list-items`, `core_get-item-definition`, `docs_*`) give null; `core_update-item-definition`, `core_delete-item` and an unknown Fabric tool give a reason; modeling `ConnectFabric`, `DeployToFabric` and `Connect` to `powerbi://` give a reason; `ConnectFolder` and `localhost` give null; `fab deploy`, `fab import`, `az rest --method post` to `api.fabric.microsoft.com` and `Invoke-RestMethod -Method Post` to `api.powerbi.com` give a reason; `fab ls`, `az rest` GET and `npm run build` give null.
- [ ] Failing process tests: a write in a workspace prints `permissionDecision: "ask"`; outside a workspace prints nothing; unreadable input asks.
- [ ] Implement, run `node --test tests/guard.test.js`, commit `feat: ask before anything writes to a Power BI workspace`.

### Task 2: Several reports and `pbi uses` (Claude; fixture and output by Codex)

**Files:** Create `cli/lib/reports.js`, `cli/commands/uses.js`, `tests/reports.test.js`, `tests/fixtures/two-reports/`; modify `cli/lib/audit.js` (export `boundModel`, `reportRefs`), `cli/lib/req.js`, `cli/commands/req.js`, `cli/lib/req-import.js`, `cli/lib/help.js`, `cli/pbi.js`

**Interfaces:**
- `listReports(root, project): { name, path, model: string | null }[]`, paths relative to the project with `/`
- `siblings(reports, name): string[]`, other reports on the same model
- `usesOf(root, project, object): { reports: { report, pages: string[] }[], measures: string[] }`
- `setReport(root, { project, id, report })`; command `pbi req report <REQ-id> "<report>"`
- `reportsOf(req, reports): string[]`: the `report` field, else the only report, else `[]`

- [ ] Failing tests: discovery, `_archive` skipped, duplicate name resolved to `report/`, siblings, uses across two reports; `setReport` keeps `updated`, `version`, `change_state` and `validate` stays clean; unknown report name refused; `Report` column imported and exported.
- [ ] Implement, run the full suite, commit `feat: several reports per project, and pbi uses`.

### Task 3: Stages (Claude)

**Files:** Create `cli/lib/release.js`, `tests/release.test.js`

**Interfaces:**
- `readPublish(root, project): { stages: { name, workspace, workspaceId, settings }[], error: string }`, no file gives no stages and no error
- `savePublish(root, project, { stages })`

- [ ] Failing tests: none, one and three stages; duplicate stage name or workspace ID refused; ID that is not a GUID refused; credential refused; malformed file reported and not overwritten.
- [ ] Implement, commit `feat: optional publish stages per project`.

### Task 4: Record, check, notes (Claude)

**Files:** Modify `cli/lib/release.js`; create `cli/commands/release.js`; modify help files

**Interfaces:**
- `addRelease(root, { project, stage, reports, reqs?, method, result?, note?, baseline? }): { id }`; methods `desktop | pipeline | agent | baseline`; results `recorded | failed`
- `listReleases(root, project): object[]`
- `stageState(root, project): { stages, reports: { name, at: Record<stage, { state, date, id }> }[], waiting: Record<stage, string[]>, history }`
- `checkRelease(root, { project, reports, stage }): { ok, blockers: string[], warnings: string[], reqs: string[] }`
- `releaseNotes(root, { project, id }): string`

- [ ] Failing tests: the five Review Focus lines; siblings on a shared model listed; one audit event with the chain still valid; REQ files byte-identical after `addRelease`; notes hold only client-visible titles.
- [ ] Implement `pbi release setup|check|add|notes|list`, commit `feat: pbi release checks and records what was published where`.

### Task 5: Board and band (Claude)

**Files:** Modify `cli/lib/board.js`, `cli/lib/board-server.js`, `templates/board.html`, `hooks/band/objects.ts`; test `tests/board-releases.test.js`

**Interfaces:** Consumes `stageState`, `listReports`, `reportsOf`. Project data gains `reports` and `releases` (absent without `publish.json`); server action `release`.

- [ ] Failing tests: data unchanged without `publish.json`; `revision()` changes after a release; client copy has no workspace ID, workspace name, setting or note; action records a release; next action names report and stage.
- [ ] Implement the Releases tab, report filter, report-then-page grouping and "Done, not in <last stage> yet".
- [ ] Look at it in a browser: light, dark, 320 px and 1440 px, no stages and three stages. Commit `feat: Releases tab on the board`.

### Task 6: Words and docs (draft Codex, review Claude)

**Files:** `rules/getpbiwright.md`, `skills/pbi-release/SKILL.md`, `scripts/features.js`, `docs/guide.md`, `PRODUCT.md`, `DESIGN.md`, `README.md`, then `npm run build:rules`

- [ ] State the guard's limits, the `.pbix` route and the Pro-only route. Run `npm test` and `node scripts/smoke.js`. Commit `docs: reports, releases and the guard`.

### Task 7: Read-back (moved to 0.6.0 on 2026-12-31: the workspace test has not happened yet)

- [ ] With the user's throwaway workspace: publish, export, publish, export, compare. If stable, add `pbi release verify`; if not, move it to 0.6.0 and say so in STATUS.md.
