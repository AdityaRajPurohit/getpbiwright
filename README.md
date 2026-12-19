# getPbiWright

getPbiWright, by getDataWright: lean agent mode for Power BI

It gives your AI agent a lean Power BI mode (make the smallest change that fully works, reuse what exists) and a private, self-improving knowledge base (KB) per client. Works with Claude Code (full features) and 9 other agents (rules + CLI).

## What goes wrong without it

- The agent creates a new table for a column that already exists on another table.
- It writes a new SQL query when an existing view already answers the question.
- It over-complicates simple logic (DAX and one-off scripts).
- It re-troubleshoots the same gotcha in every project, because findings stayed in one project's notes.

## Install (30 seconds)

Requires Node 22+.

**Claude Code (full features: skills, hooks, status line)**

```
/plugin marketplace add AdityaRajPurohit/getpbiwright
/plugin install getpbiwright@getpbiwright
/pbi-init
```

While the plugin is enabled, Claude's Bash tool finds `pbi` on its PATH. For Claude's PowerShell tool, and on hosted Claude surfaces (claude.ai, Cowork) that may not allow plugins with a `bin/` folder, also run `npm i -g getpbiwright`.

**Claude Code without the plugin** (VS Code extension where `/plugin` is missing, or no Claude app). Use the file route:

```
npm i -g getpbiwright
pbi init
pbi install --agent claude-md
```

This writes the rules into `CLAUDE.md` and the two Microsoft MCP servers into `.mcp.json`. Restart Claude Code and approve the project MCP servers when asked. You lose the slash commands and status line; `pbi …` commands still work.

**Any other agent** (Codex, Cursor, Copilot, Gemini CLI, Windsurf, Kiro, Cline, OpenCode, Qoder). Run in the folder where you want the workspace:

```
npm i -g getpbiwright
pbi init
pbi install --agent <id>
```

The agent runs `pbi …` commands, so the global install puts `pbi` on PATH. To try it without installing: `npx getpbiwright init` (the agent then needs `npx getpbiwright` in place of `pbi`).

`<id>`: `codex`, `cursor`, `copilot`, `gemini`, `windsurf`, `kiro`, `cline`, `opencode`, `qoder`, or `all`. Details per agent: [INSTALL.md](INSTALL.md).

## GitHub Copilot (VS Code) in 5 steps

1. `npm i -g getpbiwright`, then in your workspace folder run `pbi init` and `pbi install --agent copilot`.
2. Open that folder in VS Code and switch Copilot Chat to **Agent** mode.
3. Open `.vscode/mcp.json` and click **Start** above `powerbi-modeling` (and `fabric` if you use it). Check the tools icon in chat shows them enabled.
4. First session only: the agent asks you to accept Microsoft's Power BI Authoring MCP EULA (https://go.microsoft.com/fwlink/?LinkId=2381247) before it touches the model. It never accepts for you. Read it, then say "I accepted the EULA" and it records the acceptance. Later sessions reuse it.
5. Ask for the change. The rules in `.github/copilot-instructions.md` tell the agent to use the modeling MCP, not hand-edit TMDL. Check with `pbi doctor`.

If Desktop shows "Fix this" errors after a file-level edit, close Desktop without saving and reopen the .pbip: Desktop holds the old model in memory.

## Workspace

A workspace is one client or organisation. It is your own folder, ideally your own private git repo. Created by `pbi init`:

```
<Client> Power BI/
├── pbi-workspace.json     name, mode level, db connection name (never credentials)
├── AGENTS.md / CLAUDE.md  "read kb/INDEX.md first" + workspace rules
├── kb/                    private knowledge base
├── projects/
│   └── _template/         copied by `pbi new <name>`: NOTES.md, model/, report/, requirements/, sql/
├── theme/
└── _archive/              superseded material; move here, never delete
```

## Knowledge base

- One fact per Markdown file in `kb/facts/`: type, subject, source, verified date, short body.
- The agent searches `kb/` before creating a table, column, query or measure (`pbi kb find <term>`).
- New findings are saved with `pbi kb add`; an exact subject+type duplicate is refused.
- `pbi kb stale` lists facts whose table or column is missing from `kb/schema/`; `pbi kb touch <file>` updates a fact's verified date.
- `pbi kb promote` prints a scrubbed draft you can submit as a pattern. It only prints; nothing is uploaded.

## Commands

| Command | Does |
|---|---|
| `pbi init [--name X]` | create a workspace in the current folder |
| `pbi new <name>` | add a report project folder |
| `pbi kb add\|find\|index\|stale\|touch\|promote` | manage the knowledge base |
| `pbi mode [lite\|full\|strict\|off]` | show or set the level |
| `pbi install --agent <id\|all>` | write agent rules and MCP config |
| `pbi doctor` | check the setup |
| `pbi audit [path] [--strict] [--json]` | find waste in a Power BI project: auto date tables, unguarded `/`, bidirectional links without a reason, duplicate dims, unused tables and columns. Exit 1 on errors. |
| `pbi db`, `pbi edit`, `pbi shot` | coming |

Claude Code slash commands: `/pbi`, `/pbi-prompt`, `/pbi-save`, `/pbi-wrap`, `/pbi-init`, `/pbi-new`, `/pbi-doctor`, `/pbi-audit`. Gemini CLI and OpenCode get the same commands where their format supports them.

Client data never leaves your workspace. `pbi doctor` asks npm for the latest versions, and `npx` downloads the Microsoft MCP servers; neither sends client data.

Inspired by Ponytail (Dietrich Gebert). MIT licensed. More at [getdatawright.com](https://getdatawright.com).
