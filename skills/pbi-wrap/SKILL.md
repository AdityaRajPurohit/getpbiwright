---
name: pbi-wrap
description: Save state, capture new findings into the KB, and append a 3-line entry to the project LOG. Use when the user says wrap up or types /pbi-wrap.
---

1. Do `pbi-save` (rewrite State, Decisions, Open items, Next step in `projects/<P>/NOTES.md`).
2. List the findings from this session that are not in the KB. Run `pbi kb find` for each to confirm it is missing, then record each with `pbi kb add --type <type> --subject <subject> --source <source> --project <P> -- <body>` (types include definition, environment and open-question; add `--system <source-id>` and `--evidence unverified|assumption` where they apply). If models changed, run `pbi kb catalog`. If it prints `exists <file>`, run `pbi kb touch <file>`.
3. Append `YYYY-MM-DD: <3 lines>` to `projects/<P>/LOG.md` (today's date).
4. Reply with one summary line and the next action.
