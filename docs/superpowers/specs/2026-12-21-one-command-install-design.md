# One-command install and upgrade (0.3.3)

Approved by the user 2026-12-21.

## Why
Testing 0.3.2 from npm, an ordinary upgrade left the band on the old version: a user-scope 0.3.1 plugin copy and a project-scope 0.3.2 copy coexisted and the old one won; restarts could not fix it. The same workspace also had the rules twice (CLAUDE.md block from `claude-md` plus the plugin's session-start rules), two `fabric` MCP servers (`.mcp.json` and the plugin), and `pbi install --agent claude` printed the manual `/plugin` lines even on success. `pbi doctor` saw none of it. A normal user cannot diagnose this.

## Goal
`npm i -g getpbiwright`, `pbi init`, `pbi install --agent claude` gives a working setup; after a later `npm i -g getpbiwright`, `pbi update` brings everything in line. Anything out of line is named by doctor and the session-start hook with one fix: `pbi update`.

Non-goals: changing other agents' adapters; touching other workspaces' plugin copies; auto-running npm.

## Design
- **One plugin copy, user scope.** `pbi install --agent claude`: refresh the marketplace; `claude plugin update getpbiwright@getpbiwright --scope user` if a user copy exists, else `install --scope user`; uninstall project/local copies registered for this workspace; then install Microsoft's `powerbi-authoring` as today. On success print one line: `Ready. Restart Claude Code.` No manual lines unless something failed.
- **No doubles in the workspace.** After the plugin is in, remove our managed `CLAUDE.md` block (markers; the rest of the file is kept) and our unmodified `fabric`/`powerbi-modeling` entries in `.mcp.json` (entries the user changed stay). The plugin's `plugin.json` drops `powerbi-modeling`, which `powerbi-authoring` already brings.
- **`pbi update`.** Repairs after an npm upgrade: if the workspace uses Claude (plugin copy, CLAUDE.md block or `.mcp.json` from us), run the `claude` install above; reinstall any other agent whose rules file is stale (`staleRules`). Says whether npm has a newer version than the running CLI and, if so, to run `npm i -g getpbiwright` first.
- **Doctor.** New check `claude getpbiwright plugin`: warn when missing, older than the CLI, installed in more than one scope for this workspace, or when CLAUDE.md still holds our block next to the plugin. Every warning says `run pbi update`.
- **Session start.** If CLAUDE.md holds our block while the plugin runs, add one line: rules are loaded twice, run `pbi update`.
- **Docs.** README and INSTALL show one Claude route (`npm i -g`, `pbi init`, `pbi install --agent claude`) and `pbi update` for upgrades; `claude-md` is the fallback when there is no `claude` CLI.

## Approaches considered
1. Repair inside `pbi install`/`pbi update` (chosen): explicit, testable with a stubbed CLI, works from npm.
2. npm `postinstall` that updates the plugin: runs on every global install, fails silently behind proxies, and surprises users. Rejected.
3. Session-start hook auto-updating the plugin: a hook changing Claude's setup mid-session. Rejected.

## Left to the builder
Exact wording of messages; how `pbi update` detects "uses Claude" beyond the three signals above.
