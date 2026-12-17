---
name: pbi
description: Set or show the getPbiWright lean Power BI mode level (lite, full, strict, off) and restate the rules. Use when the user types /pbi or asks to switch the mode.
---

Set the level the user asked for by running `pbi mode <level>` (levels: `lite`, `full`, `strict`, `off`). With no level, run `pbi mode` and report the current one. Then restate the rules in this order, taking the first that works:

1. Does it need to exist? Name what you skipped.
2. Already in the model? Use the existing column or measure. A dimension table for a column already on the fact is waste unless it is shared by 2 or more facts.
3. Already in the KB or source? Use the existing view or query.
4. Built-in Power BI feature before custom DAX tables or Python.
5. Simplest DAX that is correct on blanks and single-member populations.
6. Never cut: correct relationships and filter paths, RLS, refresh safety, the user's requirement.

Levels: `lite` advises only; `full` (default) applies the rules; `strict` refuses a new table or query until the KB and model search is shown; `off` disables them.
