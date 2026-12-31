# Guide

The reference for getPbiWright. New here? Start with the [README](../README.md).

- [The rules](#the-rules)
- [The knowledge base](#the-knowledge-base)
- [The audit](#the-audit)
- [Requirements](#requirements)
- [The board](#the-board)
- [The band](#the-band)
- [Commands](#commands)
- [Updating](#updating)

## The rules

The agent follows six rules, in order. It takes the first one that works.

1. **Does it need to exist?** If not, skip it and say what was skipped.
2. **Already in the model?** Use the existing column or measure. A dimension for a column already on the fact is waste, unless 2 or more facts share it.
3. **Already in the KB or the source?** Reuse the existing view or query.
4. **Built-in feature first.** Field parameters, calculation groups and built-in visuals before custom DAX tables or Python.
5. **Simplest correct DAX.** Guard `DIVIDE`, handle blanks and single-member filters.
6. **Never cut** correct relationships, RLS, refresh safety, or what you actually asked for.

The agent also uses Microsoft's `powerbi-modeling` MCP for model changes instead of editing files by hand, because the MCP checks each change against a real engine.

Three levels: `lite` (advises only), `full` (default), `strict` (no new table, column, query or measure until it has shown the searches that found nothing). Switch with `pbi mode <level>`.

The rules live in one file, [rules/getpbiwright.md](../rules/getpbiwright.md). Everything else in this repo loads that file into different agents.

## The knowledge base

Each client gets a private workspace folder with a `kb/` inside it. One fact per Markdown file: what a column really means, which view to use and why, a measure definition, a gotcha, a decision.

```
<Client> Power BI/
├── pbi-workspace.json     name, level, db connection name (never credentials)
├── AGENTS.md / CLAUDE.md  "read kb/INDEX.md first" plus workspace rules
├── kb/                    private knowledge base
│   ├── facts/             one fact per file (pbi kb add)
│   ├── sources/           one file per system: SQL, CRM, files, services (pbi kb source add)
│   ├── schema/<source>/   object definitions, any depth
│   ├── catalog/           generated from your models (pbi kb catalog); never edit
│   └── library/           your long-form docs, queries and scripts
├── projects/
│   └── _template/         copied by `pbi new <name>`: NOTES.md, model/, report/, requirements/, sql/
├── theme/
└── _archive/              superseded material; move here, never delete
```

- The agent searches before it builds: `pbi kb find <term>`.
- It saves what it learns: `pbi kb add`. An exact duplicate is refused.
- `pbi kb stale` lists facts that point at a table or column that no longer exists.
- `pbi kb promote` prints a scrubbed draft you can submit as a public pattern. It only prints. Nothing is uploaded.
- Fact types: column-meaning, use-this-source, measure, gotcha, rule, decision, definition, environment, open-question. A fact can name the system it is about (`--system`) and how sure it is (`--evidence fact|unverified|assumption`).
- `pbi kb catalog` reads every `*.SemanticModel` and writes sources, tables, measures, relationships and bound reports to `kb/catalog/`. It never changes a model. `pbi doctor` warns when the catalog is older than a model.
- `/pbi-kb-harvest <doc>` turns one long-form doc into facts. The agent proposes, you approve each batch.
- `pbi kb` refuses passwords, tokens, keys and connection strings with credentials.

### Adopt an existing folder

Already have a Power BI folder with your own layout? `pbi organize` moves it into this one: `Projects/X/MasterDataset` becomes `projects/X/model`, `kb/db/schema` becomes `kb/schema/db`, other kb folders go to `kb/library/`. Path mentions in your `.md` and `.txt` files are rewritten, and `.gitignore` rules follow the folders they name, so ignored files stay ignored. In scripts (`.py`, `.ps1`, `.sql`, `.js` and similar) only paths of two or more folders, such as `kb/db/queries`, are rewritten. Anything less certain is listed under Manual checks with its line number: single folder names, absolute paths, wildcard rules.

1. Close Power BI Desktop and commit your work.
2. Run `pbi organize` and read the plan: moves, link rewrites, manual checks, skipped items.
3. Answer `y` to apply. It uses `git mv` for tracked files and writes a journal to `_archive/`.
4. Changed your mind? `pbi organize --undo _archive/organize-<ts>.json` restores every file.

Client data stays in your workspace. Keep that folder in your own private git repo.

## The audit

`pbi audit` reads a Power BI project folder and lists waste with `file:line`. This is its real output on the sample project in [examples/sample-pbip](../examples/sample-pbip), which has one planted problem per rule:

```
$ pbi audit examples/sample-pbip
Sample.SemanticModel/definition/relationships.tmdl:7: error relationship-no-reason returns-customer: bidirectional relationship without a "/// reason:" comment above it
Sample.SemanticModel/definition/tables/LocalDateTable_8d1f2a.tmdl:1: error auto-date-table LocalDateTable_8d1f2a: auto date/time table: turn off auto date/time and use one shared date table
Sample.SemanticModel/definition/tables/Product.tmdl:1: warning dim-duplicates-fact-column Product: every column already exists on Sales, which is its only fact: use them there (a dim pays off only when 2+ facts share it)
Sample.SemanticModel/definition/tables/Sales.tmdl:12: error divide-unguarded Sales[Avg Price]: uses "/" so a zero or blank denominator errors: use DIVIDE()
Sample.SemanticModel/definition/tables/Sales.tmdl:47: warning unused-column Sales[LegacyFlag]: no relationship, measure or report field uses this column
Sample.SemanticModel/definition/tables/Scratch.tmdl:1: warning unused-table Scratch: no relationship, measure or report field uses this table
3 errors, 3 warnings
```

Errors exit with code 1, so it works in CI. `--strict` turns warnings into errors, `--json` prints machine-readable output. Each rule has a bad/good example in [patterns/](../patterns/). If a flagged item is deliberate, add a `/// reason: ...` line above it and the audit accepts it. For a bidirectional or many-to-many relationship you can instead write `reason: ...` in the description of either table it joins, which the modeling tools can set (they cannot set a relationship's own description). A division by a nonzero number written in the measure (`/ 100`) is never flagged.

## Requirements

Every requirement or change you state in chat, paste from ADO, Jira or an email, or drop into `projects/<P>/requirements/inbox/` (.md, .txt, .csv, .xlsx) ends up as one `REQ-###.md` file. A new session rebuilds the state from those files alone.

- The agent shows a draft first (new, enhances, modifies, conflicts with or supersedes REQ-x) and writes only after you confirm.
- Your words are kept verbatim. A change bumps the version, keeps the old text under History and appends to a hash-chained `audit.jsonl` that `pbi req validate` checks.
- `Approved` needs evidence of the yes. For finished work, evidence is optional: the board shows what is missing and never blocks.
- `INDEX.md`, `DASHBOARD.md` and the xlsx export are generated from the REQ files. Nobody edits them by hand.
- A change that modifies, supersedes or conflicts with another requirement creates an `IMPACT-###.md`. The decision stays yours.

Capture is best-effort. The rules ask the agent to capture, and the hooks remind you at the end of a turn. Nothing forces it. There is no ADO or Jira sync and no credentials: `external_ref` only detects re-imports.

## The board

`pbi board --open` starts a small server on your own machine and opens the board. Requirements you type there become `REQ-###.md` files in `projects/<P>/requirements/`, status New.

- **Work** shows the one next thing, then work grouped as Needs you, Blocked, Doing, To do, Done this week, Additional Works, Later and Earlier. Needs you means: check, publish, decide or answer. To do is split by report page when requests name one: a `Page: Overview` line in the interpretation, or a Page, Tab, Section or Area column in an imported file. Your ticket number (`external_ref`) shows on each row. Click an item for its original words, history, proof and actions.
- **Insights** shows model health from the audit, the matrices, recent facts and your sessions.
- **Releases** appears once a project has publish stages. It shows where each report is, what waits for which stage, and the history. "Recorded" means someone wrote the publish down; the board does not look inside the workspace. **Record a publish** writes down one you already did. The board itself never publishes.
- With more than one report, **Work** gets a report filter, and the To do list is grouped by report, then page.
- **Safety:** it answers only on 127.0.0.1, with a new secret address each run. It stops after 30 idle minutes. Do not share the address.
- **No server?** `pbi board` writes the same board as a file. The form then gives you a command to copy instead of a Save button.

| Board | What it shows |
|---|---|
| Workspace (`.getpbiwright/board.html`) | All work, plus sessions with time, cost and tokens. |
| Client (`pbi board --client`, `.getpbiwright/board-client.html`) | A page you can show the client: no sessions, cost, original wording, history or inbox. |
| Global (`~/.config/getpbiwright/board.html`, or `$GETPBIWRIGHT_HOME/board.html`) | Counts across workspaces. Its stored copy has no requirement names, titles or model objects. |

The `.getpbiwright/` folder is gitignored because it holds workspace data. `pbi doctor` fails if git tracks files in it.

## Reports and releases

**Several reports.** Put every report of a project in `projects/<P>/report/`. When there is more than one, name the report on a request: `pbi req report REQ-004 "Finance"`, or `--report` when you add it. With one report there is nothing to set. To see which pages and measures use something, run `pbi uses "Sales[Margin]"`.

**Stages are optional.** A stage is a Power BI workspace you publish to. Use Dev, Test and Prod, any other names, or just one. Without stages the board and band stay as they were. Keep one copy of each report on disk, not one per stage.

```
pbi release setup --stage "Dev=Sales Dev" --stage "Prod=Sales" --live Prod
pbi release check --stage Prod --report Overview
pbi release add --stage Prod --report Overview
```

1. `setup` saves the stages in `projects/<P>/publish.json`. `--live Prod` says the reports are already there, so work you finished earlier does not show as waiting. Never put a password in this file.
2. `check` reads the files before you publish: fields that no longer exist, work that is half done or untested, and other reports on the same model that will change too. A report on a published model is checked against the copy of that model in the project, found by name; the published one may differ, so a missing field is then something to look at, not an error.
3. Publish as you do now, from Power BI Desktop or with a Microsoft deployment pipeline. getPbiWright does not publish.
4. `add` writes the publish down as `projects/<P>/releases/REL-001.md`. It never changes a request. Add `--failed` when it did not work.

`pbi release list` shows what is where, and `pbi release notes` writes what changed in words for the client.

**The guard (Claude Code only).** In a getPbiWright workspace, Claude Code asks you before a Fabric tool, `fab`, `az rest` or another shell command changes something in a Power BI workspace. It also asks before the modeling MCP connects to a model in a workspace or deploys one. Once you allow that connection, edits to that model are live and it does not ask for each one. It reads the command, not what is inside a script file, so a script can get past it. Other AI tools have only the written rule.

**Good to know**
- With only a `.pbix` you can record publishes, but `check` and `pbi uses` need a Power BI project. In Desktop: File, Save as, Power BI project files (`.pbip`).
- Deployment pipelines need Fabric, Premium or Premium Per User. With Pro, publish from Desktop and record it.

## The band

Claude Code only. One row above the prompt shows the thing that needs you most, then the buttons.

- **+ Requirement** opens a short form and saves it.
- **Save state** asks Claude to log this session's changes and write `projects/<P>/NOTES.md`. Start a new session, say "resume", and it carries on from there.
- **Board** opens the live board.
- **Details** shows the counts, changed objects with a form to log them, the level, and the session's time and cost.

As the context window fills, the row shows `Context NN% full`: amber from 70%, red from 85%. From 70%, Claude also ends each reply with a line asking you to save state and start a new session.

Report or model work already done is logged in one step with `pbi req log "<what and why>" --for REQ-x --kind fix --objects "..."` and shows inside that request. Without `--for` it is listed under **Additional Works**: changes nobody asked for, such as aligning filters. With `--client-visible no` and no `--for` it is internal: only in INDEX.md, not on the board, the client copy or the export. Do not log effort sheets, notes or scripts. A change to a measure, column, relationship, role, page or filter counts as client-visible. Add `--client-visible no` when only descriptions or `/// reason:` lines changed.

## Commands

| Command | What it does |
|---|---|
| `pbi init [--name X]` | Create a workspace in the current folder. |
| `pbi new <name>` | Add a report project folder. |
| `pbi kb add\|source\|find\|index\|stale\|touch\|promote\|catalog` | Manage the knowledge base. |
| `pbi organize [--yes] [--json] [--undo <journal>]` | Move an existing folder into the workspace layout, after a prompt. |
| `pbi req add\|change\|log\|status\|approve\|hold\|link\|impact\|import\|export\|index\|validate\|summary` | Capture and track requirements. |
| `pbi board [--open] [--client] [--static] [--serve]` | Write or open the board. |
| `pbi audit [path] [--strict] [--json]` | Find waste in a Power BI project. Exit 1 on errors. |
| `pbi mode [lite\|full\|strict\|off]` | Show or set the level. |
| `pbi install --agent <id\|all> [--no-skills]` | Set up an AI tool. |
| `pbi update` | Repair and refresh the setup after an upgrade. |
| `pbi doctor` | Check the setup. |
| `pbi uses "Sales[Margin]"` | The report pages and measures that use a measure or column. |
| `pbi release setup` | Set the publish stages, and say what is already there. |
| `pbi release check` | Check the files before a publish. |
| `pbi release add` | Record a publish that already happened, including a failed attempt. |
| `pbi release notes` / `pbi release list` | What changed, for the client / what is where and what waits. |

`pbi <command> --help` shows the options of one command.

The skills below are slash commands in Claude Code, Gemini CLI and OpenCode. In any tool you can also just ask: "save state", "wrap up" or "pbi prompt <ask>".

| Skill | What it does |
|---|---|
| `/pbi` | Shows or changes the level. |
| `/pbi-init`, `/pbi-new`, `/pbi-doctor` | Run the matching command and explain the result. |
| `/pbi-prompt <rough ask>` | Rewrites a vague ask into Goal, Targets, Data fields, Steps, Done, Ask me first. Waits for your `go`. |
| `/pbi-req` | Captures a requirement or change: draft first, writes after your yes. |
| `/pbi-save` | Writes the current state, decisions and next step into the project's `NOTES.md`. |
| `/pbi-wrap` | Saves state, records new findings, adds a 3-line entry to the project log. |
| `/pbi-audit` | Runs `pbi audit` and explains each finding. |
| `/pbi-kb-harvest <doc>` | Proposes facts from one long document. Records only the ones you approve. |

Claude Code also has `/pbi-board`, which opens the board.

## Updating

Run `npm i -g getpbiwright`, then `pbi update` in the workspace, then restart your AI tool. `pbi update` brings the Claude plugin to the same version, removes duplicate copies, and refreshes the rules and skills of other tools. Skills you edited are left alone. Microsoft's servers use `@latest`, so they update on every start.

Maintainers: every PR that changes shipped files must bump `version` in `package.json` and `.claude-plugin/plugin.json`, then run `npm run build:rules`. CI fails the PR otherwise. For a change that should not ship, add the `no-release` label.
