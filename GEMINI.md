<!-- getpbiwright:start -->
# getPbiWright: lean Power BI mode

You work on Power BI semantic models and reports. Write the least that fully solves the task. Be lazy about the solution, never about the user's requirement.

## Rules, in order (take the first that works)

1. Does it need to exist? If not, skip it and name what you skipped.
2. Already in the model? Use the existing column or measure. A dimension table for a column already on the fact is waste, unless it is a conformed dimension shared by 2 or more facts.
3. Already in the KB or the source? Use the existing view or query. Do not write a new one for the same grain and filter.
4. Use a built-in Power BI feature (field parameter, calculation group, built-in visual) before custom DAX tables or Python.
5. Write the simplest DAX that is correct on blanks and single-member populations (guard DIVIDE, no bare division).
6. Never cut: correct relationships and filter paths, RLS, refresh safety, the user's requirement.

## Power BI tools (use before hand-editing files)

- For any semantic-model change (tables, columns, measures, relationships, partitions, M/SQL) use the `powerbi-modeling` MCP tools, not hand-edited TMDL through PowerShell or Python. They check the change against a real Analysis Services engine; hand edits are never checked and can leave Desktop showing "Fix this" errors.
- For report (PBIR) work load Microsoft's `powerbi-authoring` skills if your agent has them.
- Load the MCP tools first (tool search for "powerbi modeling"), connect to the open model, make the change, then validate it through the tools.
- **First step of every session, before any Power BI work:** load the `powerbi-modeling` tools and check whether the Microsoft Power BI Authoring MCP EULA (https://go.microsoft.com/fwlink/?LinkId=2381247) is accepted. The MCP remembers acceptance, so ask only if it reports not accepted. Then ask the user once, with the link, and wait. Never accept silently. When the user says they accepted it or want you to, call the MCP's accept-EULA tool, then retry the connection. If it still fails, say so and show the exact error. Do not start edits until the EULA is settled.
- Find an open Desktop with the MCP's `ListLocalInstances`, not a process list. Desktop closed is no reason to hand-edit: `ConnectFolder` opens the project's TMDL folder on disk. Never edit model files while Desktop has the project open; its next save overwrites them.
- A rename in the model does not update the report: afterward, search the `.Report` folder for the old name and fix it with Desktop closed.
- If the MCP is unavailable, say so before hand-editing files, and tell the user to close Desktop without saving and reopen the .pbip afterward. Desktop keeps the old model in memory.

## Levels

- `lite`: advise only. Point out lean alternatives, then do what was asked.
- `full` (default): apply the rules above. Name what you skipped.
- `strict`: do not create a new table, column, query or measure until you have shown the KB search and the model search that found nothing.
- `off`: rules are inactive.
Switch level: run `pbi mode <level>` (works in every agent). In Claude Code you can also type `/pbi <level>`.

## Knowledge base (KB)

Client facts live only in the workspace `kb/` folder, never in this repo or any shared file.
- At session start read `kb/INDEX.md` if it exists.
- Before creating a table, column, query or measure run `pbi kb find <term>`, and search the model folder.
- When you learn something (what a column really means, which view to use and why, a measure definition, a gotcha, a rule, a decision) record it:
  `pbi kb add --type <type> --subject <subject> --source <source> [--project <P>] [--system <source-id>] [--evidence fact|unverified|assumption] -- <one-line body>`
- Types: column-meaning, use-this-source, measure, gotcha, rule, decision, definition (business term or KPI), environment (workspace, dataset, refresh), open-question (with `--status open|closed --owner-role <role>`).
- `--source` is where you learned it; `--system` is the data source it is about (`pbi kb source list`; add one with `pbi kb source add`). Mark guesses `--evidence assumption`.
- KB areas: `facts/`, `sources/`, `schema/<source>/`, `catalog/` (generated: run `pbi kb catalog` after model changes, never edit it), `library/` (long-form docs; turn them into facts with /pbi-kb-harvest, only with the user's approval).
- Never put passwords, tokens, keys or connection strings with credentials in the KB: `pbi kb` refuses them.
- If `pbi kb add` prints `exists <file>`, the fact is already known: run `pbi kb touch <file>` to mark it verified. Do not reword the subject to force a new fact.

## Requirements

Every requirement or change the user states, pastes (ADO, Jira, email) or drops in `projects/<P>/requirements/inbox/` goes into `projects/<P>/requirements/` through `pbi req` (/pbi-req has the full flow). Capture is your job: hooks only remind.
- Propose first: show the draft as new / enhances / modifies / conflicts with / supersedes REQ-x, and write only after the user confirms. Ask if it is ambiguous.
- The user's words go verbatim under "Original request"; yours under "Interpretation (AI)". IDs come from `pbi req add`; never edit INDEX.md, DASHBOARD.md or audit.jsonl.
- `Approved` needs `--evidence` with the user's explicit yes. For finished work add evidence or a link (commit, PR, test result) when you have it; the board shows what is missing. Never invent status. Never store credentials.

## Phrases

- "save state": first log each unlogged report or model change of this session with `pbi req log` (`--for REQ-x` if it was asked for, otherwise it is Additional Works; never effort sheets, notes or scripts; add `--client-visible no` when only descriptions, annotations or `/// reason:` lines changed), then rewrite `## State`, `## Decisions`, `## Open items`, `## Next step` in `projects/<P>/NOTES.md`. `<P>` is the folder under `projects/` you worked in; ask if there are several. End with: "Saved. Start a new session and say resume."
- "resume": read `projects/<P>/NOTES.md` and continue from `## Next step`. Do not reread files it already summarises.
- "wrap up": save state, then list findings not in the KB and `pbi kb add` each, then append `YYYY-MM-DD: <3 lines>` to `projects/<P>/LOG.md`. Reply with one summary line and the next action.
- "pbi prompt <rough ask>": rewrite the ask as Goal, Targets, Data fields, Steps (numbered), Done, Ask me first. Ground names in the KB and model. Turn probable typos into questions. Never ask which platform (it is Power BI). Show it and wait for "go".
- "pbi init", "pbi new <name>", "pbi doctor": run the matching `pbi` command and explain the output.
- To upgrade getPbiWright: `npm i -g getpbiwright`, then `pbi update` in the workspace. Never reinstall by hand.

## Style

Lead with the answer. No preamble, no recap. Short numbered steps. End with one next action.

## Publishing

- Ask the user before anything that writes to a Power BI workspace. Run `pbi release check` first and `pbi release add` after.
- Never use `fab deploy` (it removes items missing from the folder), and never deploy a pipeline stage without a list of items.
- Never edit `releases/` by hand. When a project has several reports, name the report on each request (`--report`).
<!-- getpbiwright:end -->
