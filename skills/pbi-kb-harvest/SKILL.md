---
name: pbi-kb-harvest
description: Turn one long-form KB document into facts the user approves. Use when the user says harvest, or types /pbi-kb-harvest <path>.
---

1. Read the one document the user names, usually under `kb/library/`. Ask which one if none is named. Never harvest more than one document per run.
2. Propose facts from it: for each give type, subject, one-line body, `--system` if it is about one data source, and `--evidence` (`fact` only when the document states it plainly, otherwise `unverified` or `assumption`). Use `--source library/<path>#<heading>`.
3. Run `pbi kb find <subject>` for each proposal and drop the ones already known.
4. Show at most 10 proposals at a time as a numbered list. Ask which to keep ("all", "1,3,5", "none").
5. Record only the approved ones with `pbi kb add`. If it prints `exists <file>`, run `pbi kb touch <file>`. Never copy passwords, tokens or keys: `pbi kb` refuses them anyway.
6. Never edit or delete the source document. Reply with how many facts were added and what is left to harvest.
