# Changelog

Versions before 0.5.0 are in the git history.

## 0.5.0 (not released yet)

To upgrade, run `npm i -g getpbiwright`, then `pbi update` in your workspace. `pbi update` refreshes the rules and skills it manages. Your requirements, notes and knowledge base are not converted, and publish stages and report names are optional.

### New
- **Several reports in one project.** Requests can name their report (`pbi req report`, or `--report`), and import and export have a Report column. With one report there is nothing to set.
- **`pbi uses "Sales[Margin]"`** lists the report pages and measures that use a measure or column.
- **Publish stages and release records.** `pbi release setup`, `check`, `add`, `notes` and `list` check the files before you publish and record a publish you already did. Stages are optional and can have any names. getPbiWright does not publish, and does not look inside the workspace to confirm a record.
- **Releases tab on the board**, shown once a project has stages, and a report filter on the Work tab when there is more than one report.
- **Publish guard (Claude Code only).** Claude Code asks you before the Fabric and modeling tools, `fab`, `az rest` and similar shell commands it recognises change something in a Power BI workspace. It does not read inside script files, so treat it as a safety net, not a lock. Other AI tools get the written rule.
- **`/pbi-release`**, a skill for the steps around a publish.

### Changed
- **Work is split in three.** Work logged with `pbi req log --for REQ-x` shows inside that request. Work nobody asked for is listed under Additional Works. Internal work stays off the board, the client copy and the export.
- **The board has four steps:** To do, Doing, Check and publish, Done. Your files keep their eight statuses. A new request is To do and no longer waits for a yes. Rows show your ticket number, and To do is split by report page.
- **`pbi organize`** also updates `.gitignore` rules, so ignored files stay ignored, and script paths of two or more folders. Anything less certain is listed with its line number.

### Fixed
- `pbi organize --undo` keeps files you edited after organize, and lists them.
- A slow `pbi` command no longer loses its file lock to a second one after 10 seconds.
- Importing many requirements is much faster: 300 rows took 1.4 seconds in our test, down from 117.
- One stricter check keeps passwords and keys out of facts, requirements and the audit log. Column names such as `SK_Customer` pass.
- Models with the same name each get their own file in `kb/catalog`.
- `pbi doctor` no longer offers an older version as an update.
- Done counts are per session, and board days follow your local time.
