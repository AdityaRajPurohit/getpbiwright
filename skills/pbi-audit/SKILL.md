---
name: pbi-audit
description: Audit a Power BI project for waste by running pbi audit, then explain each finding in lean terms. Use when the user types /pbi-audit or asks what is wrong or wasteful in a model.
---

Run `pbi audit` on the project folder (the one holding the `.SemanticModel` and `.Report` folders; ask only if there is more than one). Use `--strict` only if the user asks.

Then, for each finding, in order of errors first:
1. Say what it means in one sentence, using the `file:line` from the output.
2. Give the smallest fix. The patterns in `patterns/` have bad/good examples.
3. If the finding is deliberate (a `/` that is safe, a bidirectional relationship that is needed), say the user can keep it by adding a `/// reason: ...` line above it. For a relationship, `reason: ...` in the description of either joined table also works, and the modeling tools can set that. A division by a nonzero literal (`/ 100`) is not flagged.

Never edit the model to fix findings unless the user asks. If the project is open in Power BI Desktop, use the powerbi-modeling MCP, not hand-edited TMDL. End with the one finding to fix first.
