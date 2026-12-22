# Install

Requires Node 22+. Client data never leaves your workspace. `pbi doctor` asks npm for the latest versions, and the MCP servers are downloaded through `npx`; neither sends client data.

**Windows and Linux:** everything works. **macOS:** the CLI, knowledge base, audit, requirements and board work. Live model editing does not, because Microsoft ships its Power BI modeling MCP server for Windows and Linux only.

Agents marked **verified** have an adapter checked against that agent's documented format. **Generated, community-tested** adapters follow the documented format but are not yet confirmed by users; please report problems.

## Claude Code (verified)

```
/plugin marketplace add AdityaRajPurohit/getpbiwright
/plugin install getpbiwright@getpbiwright
/pbi-init
```

While the plugin is enabled, Claude's Bash tool finds `pbi` on its PATH (the plugin ships `bin/pbi`). Claude's PowerShell tool does not get it: run `npm i -g getpbiwright` once. Hosted Claude surfaces (claude.ai, Cowork) may not allow plugins with `bin/`; use the global install there too.

### Claude Code from npm (VS Code extension)

Run in your workspace: `npm i -g getpbiwright`, `pbi init`, `pbi install --agent claude`. It installs one user-scope copy of the `getpbiwright` plugin (rules hook, slash commands, band) and `powerbi-authoring` through the `claude` CLI, removes rule and MCP files an older `claude-md` install left, and prints `Ready. Restart Claude Code.` On failure it prints the manual `/plugin` lines.

To upgrade: `npm i -g getpbiwright`, then `pbi update`, then restart Claude Code. `pbi doctor` names version mismatches, duplicate copies and doubled rules; the fix is always `pbi update`.

### Claude Code without the plugin

If there is no `claude` CLI at all, run in your workspace: `npm i -g getpbiwright`, `pbi init`, `pbi install --agent claude-md`. It writes the rules block into `CLAUDE.md` and the MCP servers into `.mcp.json`. It also tries `claude plugin install powerbi-authoring@getpbiwright` (Microsoft's Power BI skills) when the `claude` CLI is on PATH; `--no-skills` skips it, and on failure it prints the manual `/plugin` lines. With the plugin route, run `/plugin install powerbi-authoring@getpbiwright` yourself. Restart Claude Code and approve the project MCP servers. No slash commands or status line. `--agent all` does not include it, so the plugin and the file route never double up.

The marketplace also lists Microsoft's `powerbi-authoring` plugin. Install it with `/plugin install powerbi-authoring@getpbiwright`.

The plugin also starts Microsoft's `fabric` MCP server. Because the plugin is installed for your user, that server starts in every project. To switch it off for one project, use `/mcp` there.

**Status line (optional).** Add to `~/.claude/settings.json`:

```json
{"statusLine": {"type": "command", "command": "node <plugin path>/hooks/statusline.js"}}
```

The plugin path is usually `~/.claude/plugins/cache/getpbiwright/getpbiwright/<version>/`. Verify it on your machine before pasting. The path contains the version, so it changes when the plugin updates: after each update, point the `statusLine` command at the new version folder.

## Every other agent

1. Install the CLI once: `npm i -g getpbiwright` (the agent runs `pbi …` commands, so `pbi` must be on PATH).
2. In the folder you want as workspace: `pbi init`
3. In the same folder: `pbi install --agent <id>` (or `--agent all`; Claude is skipped)

No-install alternative: replace `pbi` with `npx getpbiwright` (the agent must do the same).

`install` writes into the workspace folder. Files marked "block" are shared: only the text between `<!-- getpbiwright:start -->` and `<!-- getpbiwright:end -->` is managed, everything else is kept. Where an MCP config is written, your existing entries are kept. Where the agent has no known MCP config path, `pbi install` prints a snippet to paste into that agent's settings.

| Agent | `<id>` | Status | Rules file | Skills folder | MCP config |
|---|---|---|---|---|---|
| OpenAI Codex | `codex` | verified | `AGENTS.md` (block) | `.agents/skills/` | `.codex/config.toml` |
| Cursor | `cursor` | verified | `.cursor/rules/getpbiwright.mdc` | `.agents/skills/` | `.cursor/mcp.json` |
| GitHub Copilot (VS Code) | `copilot` | verified | `.github/copilot-instructions.md` (block) | `.github/skills/` | `.vscode/mcp.json` |
| Gemini CLI | `gemini` | verified | `GEMINI.md` (block) | `.agents/skills/` | `.gemini/settings.json` |
| Antigravity | `antigravity` | generated, community-tested | `AGENTS.md` (block) | `.agents/skills/` | `.agents/mcp_config.json` |
| Windsurf | `windsurf` | generated, community-tested | `.windsurf/rules/getpbiwright.md` | `.agents/skills/` | snippet |
| Kiro | `kiro` | generated, community-tested | `.kiro/steering/getpbiwright.md` | `.kiro/skills/` | `.kiro/settings/mcp.json` |
| Cline | `cline` | generated, community-tested | `.clinerules/getpbiwright.md` | `.cline/skills/` | snippet |
| OpenCode | `opencode` | generated, community-tested | `AGENTS.md` (block) | `.agents/skills/` | snippet |
| Qoder | `qoder` | generated, community-tested | `.qoder/rules/getpbiwright.md` | `.qoder/skills/` | snippet |

- **Codex** reads `.codex/config.toml` only in a project you have marked as trusted. It asks the first time you open the folder.
- **Skills** are the ten `pbi-*` skills (`pbi-req`, `pbi-save`, `pbi-audit` and so on). Add `--no-skills` to leave them out. If you edit one, `pbi update` leaves your version alone.
- **MCP servers** written or printed: `powerbi-modeling` (`@microsoft/powerbi-modeling-mcp@latest`) and `fabric` (`@microsoft/fabric-mcp@latest`). `@latest` means they update on every launch.
- **Upgrade:** `npm i -g getpbiwright`, then `pbi update` in the workspace. It refreshes the rules and skills that are already there.

## GitHub Copilot (VS Code) in 5 steps

1. `npm i -g getpbiwright`, then in your workspace folder run `pbi init` and `pbi install --agent copilot`.
2. Open that folder in VS Code and switch Copilot Chat to **Agent** mode.
3. Open `.vscode/mcp.json` and click **Start** above `powerbi-modeling` (and `fabric` if you use it). Check the tools icon in chat shows them enabled.
4. First session only: the agent asks you to accept Microsoft's Power BI Authoring MCP EULA (https://go.microsoft.com/fwlink/?LinkId=2381247) before it touches the model. It never accepts for you. Read it, then say "I accepted the EULA" and it records the acceptance. Later sessions reuse it (checked 2026-12-19: a fresh Claude Code session connected to an open model with no EULA prompt).
5. Ask for the change. The rules in `.github/copilot-instructions.md` tell the agent to use the modeling MCP, not hand-edit TMDL. Check with `pbi doctor`.

If Desktop shows "Fix this" errors after a file-level edit, close Desktop without saving and reopen the .pbip: Desktop holds the old model in memory.

## Existing workspace

Installing into a folder that already has your own layout (for example `Projects/X/MasterDataset`, `kb/db/schema`)? Run `pbi organize` after install: it shows a plan, asks `y/N`, moves the folders into the getpbiwright layout with `git mv`, rewrites path mentions in your docs, and can be undone with `pbi organize --undo <journal>`. Close Power BI Desktop first. Then run `pbi kb catalog` to index your models.

## Live board

`pbi board --open` starts a small server on your own machine (127.0.0.1 only) and opens the board. Requirements you type there are saved in `projects/<P>/requirements/`. It stops by itself when idle. If no server can start, the board opens as a read-only page.

## Check

```
pbi doctor
```

Reports versions, whether Microsoft's `powerbi-authoring` plugin is installed, and whether `kb/catalog` is older than a model. With `npx`, run `npx getpbiwright doctor`.

## Uninstall

- **Claude Code:** `/plugin uninstall getpbiwright@getpbiwright`. Remove the `statusLine` entry from `~/.claude/settings.json` if you added it. Your workspace and `kb/` stay.
- **Other agents:** delete the rules files from the table above that `pbi install` wrote, and the `pbi` and `pbi-*` folders inside the skills folder. For shared files (`AGENTS.md`, `GEMINI.md`, `.github/copilot-instructions.md`) remove only the lines between the getpbiwright markers, markers included. Remove the `powerbi-modeling` and `fabric` entries from the MCP config (or the snippet you pasted). Your workspace and `kb/` stay.
