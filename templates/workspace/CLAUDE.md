# {{name}}: Power BI workspace

Rules for AI agents working in this workspace:

1. Read `kb/INDEX.md` first.
2. Before you create any table, column, query or measure, search `kb/` and the existing model.
3. Record what you learn (column meanings, sources, gotchas, decisions) with `pbi kb add`.
4. Keep each project's state in `projects/<Project>/NOTES.md` (State, Decisions, Open items, Next step).
5. Move superseded material to `_archive/`; never delete it.
6. Never put credentials in this folder; use environment variables.
7. Capture every requirement or change with `pbi req` in `projects/<Project>/requirements/`: propose the draft, write only after the user confirms. REQ-*.md files are the truth; INDEX.md and DASHBOARD.md are generated.
8. If something from getPbiWright is missing or out of date (rules, skills, commands, the band), run `pbi doctor` and do what it says.
