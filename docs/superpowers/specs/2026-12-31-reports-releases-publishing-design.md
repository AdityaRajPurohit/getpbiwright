# Plan: several reports, releases and publishing for getPbiWright

## Context

getPbiWright assumes one report per project, and "Completed" says nothing about whether a change is live. You asked for:
- several reports in a project
- deployment stages (Dev, Test, Prod) when a project has them, never mandatory; otherwise one workspace, or none
- publishing by the agent when you allow it and give the workspace info
- a view of the pipeline on the board
- the other gaps I proposed, plus board and system improvements

**Your decisions:** Dev may publish without asking if you opt in, everything else asks. Microsoft pipeline deploys run through the optional Fabric CLI, or you click and we record. Releases gets its own tab. Two releases: 0.5.0, then 0.6.0.

## What the council changed

All five advisors said the plan had the wrong first step.

| Finding | What the plan does now |
|---|---|
| The Fabric connection we already install can overwrite a client workspace today; "publishing is off" was only a sentence | A guard that asks first is step 1 |
| A record says what we sent, not what is there now | The board says "Recorded 3 Dec". It says "Verified" only after reading the workspace back |
| Names can point at the wrong client | Stages are tied to workspace and item IDs; one workspace cannot be two stages |
| Two reports can share a model, so publishing one changes the other | Model and report are separate items; checks name every affected report |
| Dev data settings can reach Prod | Settings are stored per stage and checked before publishing |
| Publish and read-back were never tested | A test on a throwaway workspace comes before anything depends on it |

**Where I overruled it:** most advisors wanted release notes and "which reports use this measure" cut from 0.5.0. You asked for both, they are local and low-risk, so they stay. Cross-client change alerts are out: they need sign-ins to many clients, and nobody asked for them.

## Project layout

```
projects/Sales/
  model/Sales.SemanticModel
  report/Overview.Report, Finance.Report    any number of reports
  publish.json                              optional: stages and workspace IDs, never credentials
  releases/REL-001.md                       one file per publish
```

There are no Dev/Test/Prod copies of a report on disk. Copies drift and fixes land in the wrong one. The stages are Power BI workspaces; the folder is the single source.

`publish.json` holds an ordered list of stages with any names. No file means no tab, labels or reminders. One stage counts as live, so it always asks.

## Release 0.5.0: guard, check, record, show

1. **Guard.** New `hooks/pre-tool.js`, registered under `PreToolUse` in `hooks/hooks.json`. Inside a getPbiWright workspace it asks before:
   - any Fabric MCP tool that is not a read (allow known reads, ask for the rest)
   - modeling MCP deploys, and connecting to a model in a workspace, where edits are live
   - `fab`, `az rest` and direct web calls that write to Power BI or Fabric

   If it cannot read its input it asks; the shared `hook()` helper stays silent on errors, so it cannot be used unchanged. Claude Code only. Other tools get the written rule, and a script can still get around the guard. The docs say so.
2. **Test on a throwaway workspace** (needs you, see below). Publish, export, publish again, compare. Runs alongside the steps below and blocks only step 8.
3. **Several reports.** New `cli/lib/reports.js` finds reports by path, prefers `report/` over same-named copies in `model/`, skips `_archive`, and links each to its model using the logic in `cli/lib/audit.js` (`boundModel`).
   - Requests get an optional `report` field. With one report it is inferred and nothing is written.
   - Setting it must not use `changeReq`: that would reset approvals. Use `updateMeta` and keep the `updated` date.
   - Import and export get the column.
4. **`pbi uses "Sales[Margin]"`** lists the reports, pages and measures that use it, built on `reportRefs` in `audit.js`.
5. **`pbi release`** (new `cli/lib/release.js` and `cli/commands/release.js`):
   - `setup`: stages, IDs, per-stage settings, and what is already live. Without that baseline, every old request would show as waiting.
   - `check`: audit result, broken fields, unfinished or untested requests on that report, other reports on the same model, stage settings.
   - `add`: writes `REL-###.md` (items, stage, content hash, commit, requests, method, result) using `allocateId`, plus one `appendEvent` with the existing keys. New keys would break every existing audit log.
   - `notes`: client-ready text from the client-visible items.
   - Where a request is live is worked out from the release files. Nothing is written back into requests, and the 8 statuses stay.
6. **Board** (`cli/lib/board.js`, `board-server.js`, `templates/board.html`):

```
[ Work ]  [ Releases ]  [ Insights ]

Next: publish Overview to Test. 3 changes are not in Prod.

                DEV              TEST             PROD
Overview        Recorded today   Recorded 2 Dec   Verified 18 Nov
Finance         Recorded today   Unknown          Recorded 9 Dec

Waiting for PROD (2)     REQ-021 Margin card ...   REQ-024 Region filter ...
History                  29 Dec  Overview  Dev to Test  REQ-021
```

   - States: Recorded, Verified, Changed outside, Failed, Unknown. Always in words, never colour alone.
   - Work tab: filter and group by report, then page. This fixes two "Overview" pages being mixed together.
   - Finished rows say "Done, not in Prod yet" when stages exist.
   - A "Record a publish" button. The board itself never publishes.
   - `revision()` must watch the new files, or the live board will not refresh.
   - The client copy shows report names and publish dates only: no IDs, settings or internal notes.
   - The band's next action uses the same wording.
7. **Words and docs.** Rules, a `pbi-release` skill, help, feature table, guide, PRODUCT.md, DESIGN.md, `npm run build:rules`. Projects with only a `.pbix` can record publishes by hand; checks need the PBIP format, and the docs say how to save as one.
8. **Read-back, only if step 2 works.** `pbi release verify` compares an exported copy with the last release and sets Verified or Changed outside. If the test fails or has not happened, this moves to 0.6.0 and 0.5.0 ships without it.

## Release 0.6.0: publish, promote, restore

`pbi` prepares and records; the agent makes the calls through Microsoft's tools. We never handle a sign-in.

1. **"Can I publish here?"** Read-only check of sign-in, rights, licence and item IDs. If anything is missing, you get the manual steps instead.
2. **Publish, in this order:**
   1. Show account, workspace, items and requests, then ask (unless it is an opted-in Dev).
   2. Export what is live as a backup. Stop if it changed since the last release or cannot be read.
   3. Publish the model, then the report from a prepared copy linked to that stage's model ID. Your source files are never edited.
   4. Refresh, check, record. A half-finished publish is recorded as Failed with what did go through.
3. **Dev without asking.** Opt-in per project, off by default, matched by workspace ID. Never for the last or only stage.
4. **Promote.** With the Fabric CLI: Microsoft's pipeline deploy call, always with a named list of items. Without it: which button to press, then record it.
5. **Restore a previous version.** Brings back the report and model definition, not data, refresh schedules or app audiences. The confirmation says so.
6. **Checks after publishing.** Refresh worked, totals match, row-level security tested, app updated. Until then the board says "Published, not checked".

**Hard rules**
- Never use `fab deploy`: Microsoft's docs say it removes workspace items missing from the source folder.
- Never deploy a pipeline stage without naming the items: that sends everything in it.
- Backups go in `.getpbiwright/backups/`, which git ignores, because they can hold client server names and role logic.

## Who does what

| Work | Owner | Reviewer |
|---|---|---|
| Guard, reports, release logic, board, publishing | Claude | Codex |
| Test fixtures, `pbi uses` output, import/export columns, docs drafts | Codex through crew | Claude |

After approval: save this as a design doc in `docs/superpowers/specs/` with no client names (the repo is public), then write the detailed step plan. Work stays on `feat/work-split`. No push, merge or npm publish without your go-ahead.

## How we check it

- **Fixtures (made-up data):** two reports on one model that both have an "Overview" page; projects with no stages, one stage and three stages.
- **Nothing changes for existing users:** without `publish.json` the board is the same as today, and existing audit logs still validate.
- **Request safety:** setting a report or recording a release does not reset an approval or move old work into "Done this week".
- **Guard:** reads pass, every write asks, unreadable input asks. Also tried in a real Claude Code window, including auto mode.
- **Client copy:** a test fails if a workspace ID or stage setting appears in it.
- **Full run:** `npm test`, `node scripts/smoke.js`, and the board opened in a browser in light, dark and narrow widths.
- **0.6.0:** publish, promote, change outside, restore and a forced failure, all on the throwaway workspace.

## Not confirmed yet

- Publishing through these tools to a Pro workspace, and whether an exported copy can be compared reliably.
- Whether the Fabric CLI sign-in is allowed to run a pipeline deploy.
- How refresh gets triggered, and what a first publish needs for data source credentials.

The throwaway workspace test answers these. Microsoft pipelines need Fabric, Premium or PPU, so Pro-only users get direct publishing or the manual route.

## Needed from you

A throwaway Power BI workspace with no client data, for step 2. Everything in 0.5.0 except step 8 can go ahead without it.
