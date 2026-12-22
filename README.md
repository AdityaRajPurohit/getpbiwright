<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo-light.svg" height="56" alt="getDataWright getPbiWright">
  </picture>
</p>

<h1 align="center">getPbiWright</h1>

<p align="center">
  <em>The smallest Power BI change that fully works. And an agent that remembers what it learned.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-111111?style=flat-square" alt="MIT licence">
  <img src="https://img.shields.io/badge/node-22%2B-111111?style=flat-square" alt="Node 22+">
  <img src="https://img.shields.io/badge/works%20with-10%20agents-111111?style=flat-square" alt="Works with 10 agents">
  <img src="https://img.shields.io/badge/by-getDataWright-111111?style=flat-square" alt="by getDataWright">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.png">
    <img src="assets/hero-light.png" width="880" alt="getPbiWright: the smallest Power BI change that fully works. Example: asked to show product category, the agent found Sales[Category] and added 0 new objects.">
  </picture>
</p>


## Why I built this

I have built Power BI reports and models for more than seven years. Over that time I learned what separates a senior developer's work from a quick fix. A senior developer looks at what already exists before building anything. They reuse the column, the view or the measure that is already there. They keep DAX simple. They never cut a correct relationship or a row-level security rule to save time. And they write down what they learned, so the next project starts ahead.

Then AI agents arrived in report development. They are fast, and we have to keep up with them. But an agent asked for "one new number" tends to add a table, write a new query, wrap the logic in three nested `IF`s, and do the same again next week because it forgot. It works, and it leaves a mess for someone to maintain.

getPbiWright is where I put those years of knowledge and Skills. It makes the agent smarter; it makes the agent work the way an experienced Power BI developer works: look first, build the smallest thing that fully works, and remember what it found.

## What it is, in one line

**A plugin with skills and rules, plus a small `pbi` command-line tool, that makes your AI agent work like a senior Power BI developer.**

It is not an MCP server, and it does not replace Microsoft's Power BI MCP servers or skills. Microsoft's tools do the work: they edit the model, check it against a real engine and author reports. getPbiWright sits on top and tells the agent *how to behave* while using them.

| | Microsoft's Power BI MCP and skills | getPbiWright |
|---|---|---|
| Role | The hands: read and change models and reports | The judgment: what to build, what to reuse, what to skip |
| Gives the agent | Tools and authoring skills | Rules, a private knowledge base, an audit, a delivery board |
| Remembers across sessions | No | Yes, per client, in plain Markdown files |
| Use together? | Yes. getPbiWright installs and uses them. | |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/fits-dark.png">
    <img src="assets/fits-light.png" width="880" alt="Your agent, then getPbiWright (the judgment: rules, knowledge base, audit, board), then Microsoft MCP and skills (the hands that edit and check the model).">
  </picture>
</p>

## Try it in two minutes

```
/plugin marketplace add AdityaRajPurohit/getpbiwright
/plugin install getpbiwright@getpbiwright
/plugin install powerbi-authoring@getpbiwright
/pbi-init
```

That is Claude Code. Codex, Cursor, GitHub Copilot, Gemini CLI and others work too: see [Install](#install-30-seconds). Then ask for a change as usual. Run `pbi doctor` any time to check the setup.

## What you get

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/toolkit-dark.png">
    <img src="assets/toolkit-light.png" width="880" alt="Seven parts: rules, knowledge base, audit, workspace, requirements, board and doctor, each with its pbi command.">
  </picture>
</p>

1. **Rules the agent follows.** Six rules, in order, in one file: [rules/getpbiwright.md](rules/getpbiwright.md). Three levels, `lite`, `full` and `strict`, set with `pbi mode`.
2. **A private knowledge base per client.** The agent searches it before it builds and saves what it learns. See [The knowledge base](#the-knowledge-base).
3. **An audit.** `pbi audit` lists waste in a finished model with `file:line`. See [below](#the-audit-finds-the-same-waste-in-finished-models).
4. **A tidy workspace.** `pbi init` and `pbi new` create one layout for every client. `pbi organize` moves an existing messy folder into it, with an undo.
5. **Requirements that don't get lost.** Every ask becomes a `REQ-###.md` file with history. See [Requirements](#requirements).
6. **A delivery board.** A band above the prompt and a board page show open work, what is done this week and what the client can see. See [Band and delivery board](#band-and-delivery-board).
7. **A doctor.** `pbi doctor` checks versions, rules, the catalogue and that no client data is tracked by git.

The knowledge base, organize, requirements and board are extras. You can use the rules and audit alone.

## What works in your AI tool

<!-- features:start (generated by npm run build:rules) -->
| | Claude Code | Codex | Cursor | Copilot | Gemini CLI | Antigravity | Windsurf | Kiro | Cline | OpenCode | Qoder |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Lean rules in every session | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Knowledge base the agent searches first | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Model audit (`pbi audit`) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Requirements and change log | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Live board | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Ready-made skills (`pbi-req`, `pbi-save` …) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Save state and resume, by asking | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Power BI and Fabric MCP servers set up | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ◐ | ✅ | ◐ | ◐ | ◐ |
| Reminder when a change was not logged | ✅ | ○ | ○ | ○ | ○ | ○ | ○ | ○ | – | ○ | ○ |
| Band with buttons above the prompt | ✅ | – | – | – | – | – | – | – | – | – | – |
| Time and cost of each session | ✅ | – | – | – | – | – | – | – | – | – | – |

✅ works after `pbi install` · ◐ one step by hand: paste the MCP settings we print · ○ the tool allows it, not built yet · – not possible there, or not confirmed
<!-- features:end -->

## A day with it

1. You open your workspace and say: *"Show product category on the sales report."*
2. The agent runs `pbi kb find product` and searches the model. It finds `Sales[Category]` already exists.
3. It uses that column through Microsoft's modeling MCP. No new table, no new query.
4. It tells you what it skipped and why, and saves one fact: "category lives on Sales".
5. You say `/pbi-wrap`. The state, the decision and the next step are written to the project notes and a 3-line log entry. To put the change on the board, log it with `pbi req log`.

Next week, a new session starts from those files and does not rediscover anything.

## What goes wrong without it

- The agent creates a new table for a column that already sits on another table.
- It writes a new SQL query when an existing view already answers the question.
- It over-complicates simple logic (DAX and one-off scripts).
- It hand-edits TMDL files, then Power BI Desktop shows "Fix this" errors.
- It re-troubleshoots the same gotcha in every project, because the finding stayed in one chat.

## Before and after

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/before-after-dark.png">
    <img src="assets/before-after-light.png" width="880" alt="Ask: show product category on the sales report. Without getPbiWright: 3 new objects. With getPbiWright: 0 new objects, it reuses Sales[Category].">
  </picture>
</p>

You ask: *"Show product category on the sales report."*

| Without getPbiWright | With getPbiWright |
|---|---|
| Creates a `Product` dimension table, a relationship, and a refresh step. | Searches the model first, sees `Sales[Category]` already exists, uses it. |
| Writes a new view for product data. | Runs `pbi kb find product`, finds the view you already use, reuses it. |
| 3 new objects to maintain. | 0 new objects. It tells you what it skipped and why. |

## The audit finds the same waste in finished models

`pbi audit` reads a Power BI project folder and lists waste with `file:line`. This is its real output on the sample project in [examples/sample-pbip](examples/sample-pbip), which has one planted problem per rule:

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

Errors exit with code 1, so it works in CI. `--strict` turns warnings into errors, `--json` prints machine-readable output. Each rule has a bad/good example in [patterns/](patterns/). If a flagged item is deliberate, add a `/// reason: ...` line above it and the audit accepts it. For a bidirectional or many-to-many relationship you can instead write `reason: ...` in the description of either table it joins, which the modeling tools can set (they cannot set a relationship's own description). A division by a nonzero number written in the measure (`/ 100`) is never flagged.

## How it works

The agent follows six rules, in order. It takes the first one that works.

1. **Does it need to exist?** If not, skip it and say what was skipped.
2. **Already in the model?** Use the existing column or measure. A dimension for a column already on the fact is waste, unless 2 or more facts share it.
3. **Already in the KB or the source?** Reuse the existing view or query.
4. **Built-in feature first.** Field parameters, calculation groups and built-in visuals before custom DAX tables or Python.
5. **Simplest correct DAX.** Guard `DIVIDE`, handle blanks and single-member filters.
6. **Never cut** correct relationships, RLS, refresh safety, or what you actually asked for.

The agent also uses Microsoft's `powerbi-modeling` MCP for model changes instead of editing files by hand, because the MCP checks each change against a real engine.

Three levels: `lite` (advises only), `full` (default), `strict` (no new table, column, query or measure until it has shown the searches that found nothing). Switch with `pbi mode <level>`.

The rules live in one file, [rules/getpbiwright.md](rules/getpbiwright.md). Everything else in this repo loads that file into different agents.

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

Already have a Power BI folder with your own layout? `pbi organize` moves it into this one: `Projects/X/MasterDataset` becomes `projects/X/model`, `kb/db/schema` becomes `kb/schema/db`, other kb folders go to `kb/library/`. Path mentions in your `.md` and `.txt` files are rewritten; scripts that mention moved paths are listed for you to check, never edited.

1. Close Power BI Desktop and commit your work.
2. Run `pbi organize` and read the plan: moves, link rewrites, manual checks, skipped items.
3. Answer `y` to apply. It uses `git mv` for tracked files and writes a journal to `_archive/`.
4. Changed your mind? `pbi organize --undo _archive/organize-<ts>.json` restores every file.

Client data stays in your workspace. Keep that folder in your own private git repo.

## Requirements

Every requirement or change you state in chat, paste from ADO, Jira or an email, or drop into `projects/<P>/requirements/inbox/` (.md, .txt, .csv, .xlsx) ends up as one `REQ-###.md` file. A new session rebuilds the state from those files alone.

- The agent shows a draft first (new, enhances, modifies, conflicts with or supersedes REQ-x) and writes only after you confirm.
- Your words are kept verbatim. A change bumps the version, keeps the old text under History and appends to a hash-chained `audit.jsonl` that `pbi req validate` checks.
- `Approved` needs evidence of the yes. For finished work, evidence is optional: the board shows what is missing and never blocks.
- `INDEX.md`, `DASHBOARD.md` and the xlsx export are generated from the REQ files. Nobody edits them by hand.
- A change that modifies, supersedes or conflicts with another requirement creates an `IMPACT-###.md`. The decision stays yours.

Capture is best-effort. The rules ask the agent to capture, and the hooks remind you at the end of a turn. Nothing forces it. There is no ADO or Jira sync and no credentials: `external_ref` only detects re-imports.

## Install (30 seconds)

Requires Node 22+.

**Claude Code (full features: band, slash commands, hooks).** In the folder where you want the workspace:

```
npm i -g getpbiwright
pbi init
pbi install --agent claude
```

`pbi install --agent claude` uses the `claude` CLI to install the `getpbiwright` plugin (one copy, user scope) and Microsoft's `powerbi-authoring` skills, which getPbiWright needs for model and report work. It prints `Ready. Restart Claude Code.` If the CLI is missing or an install fails, it prints the `/plugin` lines to run inside Claude Code instead:

```
/plugin marketplace add AdityaRajPurohit/getpbiwright
/plugin install getpbiwright@getpbiwright
/plugin install powerbi-authoring@getpbiwright
```

**Upgrade.** Run `npm i -g getpbiwright`, then `pbi update` in the workspace, then restart Claude Code. `pbi update` brings the plugin to the same version, removes duplicate copies and rule files from older installs, and refreshes other agents' rules. `pbi doctor` names anything out of line, and the fix is always `pbi update`.

On hosted Claude surfaces (claude.ai, Cowork) that may not allow plugins with a `bin/` folder, use the global `pbi` from npm.

**Claude Code without the plugin** (no `claude` CLI, or you want plain files only):

```
npm i -g getpbiwright
pbi init
pbi install --agent claude-md
```

This writes the rules into `CLAUDE.md` and the two Microsoft MCP servers into `.mcp.json`. If the `claude` CLI is on your PATH it first installs Microsoft's `powerbi-authoring` skills (`claude plugin install powerbi-authoring@getpbiwright`); Microsoft's plugin brings its own `powerbi-modeling` server, so then only `fabric` is written to `.mcp.json` (an unmodified `powerbi-modeling` entry from an earlier install is removed). Any other copy of `powerbi-authoring` (for example from the `fabric-collection` marketplace) that applies to this workspace is uninstalled once ours is in, so one set of skills and tools remains. Other projects' copies and other Microsoft plugins such as `fabric-skills` are left alone. Add `--no-skills` to skip the skills step and write both servers. If the CLI is missing or the install fails, it prints the two `/plugin` lines to run inside Claude Code. Restart Claude Code and approve the project MCP servers when asked. You lose the slash commands and status line; `pbi ...` commands still work.

**Any other agent** (Codex, Cursor, Copilot, Gemini CLI, Windsurf, Kiro, Cline, OpenCode, Qoder). Run in the folder where you want the workspace:

```
npm i -g getpbiwright
pbi init
pbi install --agent <id>
```

`<id>` is `codex`, `cursor`, `copilot`, `gemini`, `windsurf`, `kiro`, `cline`, `opencode`, `qoder`, or `all`. Details per agent: [INSTALL.md](INSTALL.md). To try it without installing: `npx getpbiwright init` (the agent then needs `npx getpbiwright` in place of `pbi`).

### GitHub Copilot (VS Code) in 5 steps

1. `npm i -g getpbiwright`, then in your workspace folder run `pbi init` and `pbi install --agent copilot`.
2. Open that folder in VS Code and switch Copilot Chat to **Agent** mode.
3. Open `.vscode/mcp.json` and click **Start** above `powerbi-modeling` (and `fabric` if you use it). Check the tools icon in chat shows them enabled.
4. First session only: the agent asks you to accept Microsoft's Power BI Authoring MCP EULA (https://go.microsoft.com/fwlink/?LinkId=2381247) before it touches the model. It never accepts for you. Read it, then say "I accepted the EULA" and it records the acceptance. Later sessions reuse it.
5. Ask for the change. The rules in `.github/copilot-instructions.md` tell the agent to use the modeling MCP, not hand-edit TMDL. Check with `pbi doctor`.

If Desktop shows "Fix this" errors after a file-level edit, close Desktop without saving and reopen the `.pbip`. Desktop holds the old model in memory.

## Updating

| Part | How it updates |
|---|---|
| Microsoft MCP servers | Automatically. `.mcp.json` uses `@latest`, so each start fetches the newest. |
| Microsoft skills (`powerbi-authoring`) and the getpbiwright plugin | Run `/plugin marketplace update getpbiwright`, then `/plugin update`. Or turn on auto-update for the `getpbiwright` marketplace in `/plugin` > Marketplaces (off by default for third-party marketplaces). Claude Code only pulls our plugin when its version number changes. |
| `pbi` CLI and board | `npm i -g getpbiwright@latest`. |
| Rules in `CLAUDE.md`, `AGENTS.md`, `GEMINI.md` and the like | Re-run `pbi install --agent <id>`. It replaces only the text between the getpbiwright markers. |

`pbi doctor` tells you what is out of date: a newer CLI on npm, and `rules: out of date: <files>` with the exact `pbi install` command to run.

Maintainers: every PR that changes shipped files (`cli/`, `hooks/`, `skills/`, `rules/`, `templates/`, `commands/`, `bin/`, `.claude-plugin/`) must bump `version` in `package.json` and `.claude-plugin/plugin.json`, then run `npm run build:rules`. CI fails the PR otherwise. For a change that should not ship, add the `no-release` label.

## Commands

| Command | What it does |
|---|---|
| `pbi init [--name X]` | Create a workspace in the current folder. |
| `pbi new <name>` | Add a report project folder. |
| `pbi kb add\|source\|find\|index\|stale\|touch\|promote\|catalog` | Manage the knowledge base. |
| `pbi organize [--yes] [--json] [--undo <journal>]` | Move an existing folder into the workspace layout, after a prompt. |
| `pbi req add\|change\|status\|approve\|hold\|link\|impact\|import\|export\|index\|validate` | Capture and track requirements per project. |
| `pbi audit [path] [--strict] [--json]` | Find waste in a Power BI project. Exit 1 on errors. |
| `pbi mode [lite\|full\|strict\|off]` | Show or set the level. |
| `pbi install --agent <id\|all>` | Write agent rules and MCP config. |
| `pbi doctor` | Check the setup. |
| `pbi db`, `pbi edit`, `pbi shot` | Planned. |

Claude Code slash commands: `/pbi`, `/pbi-prompt`, `/pbi-save`, `/pbi-wrap`, `/pbi-init`, `/pbi-new`, `/pbi-doctor`, `/pbi-audit`, `/pbi-req`, `/pbi-kb-harvest`. Gemini CLI and OpenCode get the same commands where their format supports them. In other agents, say the phrases "save state", "wrap up" or "pbi prompt <ask>" and the rules do the same.

| Command | What it does |
|---|---|
| `/pbi-prompt <rough ask>` | Rewrites a vague ask into Goal, Targets, Data fields, Steps, Done, Ask me first. Waits for your `go`. |
| `/pbi-save` | Writes the current state, decisions and next step into the project's `NOTES.md`. |
| `/pbi-wrap` | Saves state, records new findings in the KB, adds a 3-line entry to the project log. |
| `/pbi-audit` | Runs `pbi audit` and explains each finding. |
| `/pbi-req` | Captures a requirement or change: draft first, writes after your yes. |
| `/pbi-kb-harvest <doc>` | Proposes facts from one long-form KB doc; records only the ones you approve. |

## Band and delivery board

The Claude Code band is a row above the prompt. Its level button cycles through `lite`, `full`, `strict` and `off` using `pbi mode`. It shows open, awaiting and blocked work; work done this week and how much of it the client can see; audit chain status; and session time and cost.

After a model edit to a `.tmdl` file or a write through the Power BI modeling MCP, the band shows one toast per session. The toast reminds you to log the change; it never blocks a tool call. At the end of each turn, the band records the session with `pbi board record`.

**Log change** copies a command to fill in and run:

```sh
pbi req log "<what and why>" --kind fix --objects "..."
```

`pbi req log` records work that is already done as a Completed item in one step. All work follows the same rule: approval and evidence are optional, and the board shows what is missing without blocking anything. A change to a measure, column, relationship, role, page or filter is marked client-visible; add `--client-visible no` when only descriptions, annotations or `/// reason:` lines changed. Use `/pbi-board` or the band’s **Board** button to open the board.

**Save state** asks Claude to log this session's unlogged changes and write `projects/<P>/NOTES.md` (State, Decisions, Open items, Next step), the same as saying "save state" or `/pbi-save`. Then start a new session: it mentions the saved state, and saying "resume" picks it up. A fresh session costs far fewer tokens than a long one and cannot lose context to auto-compact.

As the context window fills, the band shows `ctx NN%` and colours **Log change** and **Save state**: amber from 70%, red from 85%. From 70%, Claude also ends each reply with a line asking you to save state and start a new session.

Run `pbi board` to write the workspace board and global board. Add `--open` to open the board. Use `pbi board --client` to write a client view without session rows, cost or tokens.

| Board | What it shows |
|---|---|
| Workspace (`.getpbiwright/board.html`) | Work by status and next action, audit chain, work done this week and the client-visible count, plus workspace sessions with time, cost and tokens. |
| Client (`.getpbiwright/board-client.html`) | Work by status and next action, audit chain, and work done; no sessions, cost or tokens. |
| Global (`~/.config/getpbiwright/board.html`, or `$GETPBIWRIGHT_HOME/board.html` when set) | Session and work counts across workspaces; its stored copy has no requirement names, titles or model objects. |

The `.getpbiwright/` folder is gitignored because it holds workspace data. `pbi doctor` fails if files in it are tracked by git.

## FAQ

**Does it need a config file?**
No. `pbi init` creates a workspace, and `pbi mode` changes the level.

**Does it send my client data anywhere?**
No. Client facts stay in your workspace. `pbi doctor` asks npm for the latest versions, and `npx` downloads the Microsoft MCP servers. Neither sends client data.

**Why does the agent ask me about an EULA?**
Microsoft's Power BI Authoring MCP requires you to accept its EULA once. The agent never accepts for you. It shows the link and waits.

**How well is each agent supported?**
Claude Code gets everything (slash commands, hooks, status line). Codex, Cursor, GitHub Copilot and Gemini CLI have adapters checked against each agent's documented format. The rest are generated and marked community-tested in [INSTALL.md](INSTALL.md). All adapters are format-checked in CI.

**What if I really need the extra table?**
Say so. The agent builds it. It just has to name what it skipped first, and in `strict` mode it has to show that it searched.

## Contributing a pattern

Patterns are generic rules with a bad and a good example, with invented names only. See [patterns/](patterns/). Never paste client tables, columns or numbers.

## License

MIT. By [getDataWright](https://getdatawright.com). Inspired by [Ponytail](https://github.com/DietrichGebert/ponytail) (Dietrich Gebert).
