---
name: pbi-prompt
description: Rewrite a rough Power BI request into a precise prompt (Goal, Targets, Data fields, Steps, Done, Ask me first) grounded in the KB and open model, then wait for approval. Use when the user types /pbi-prompt or gives a vague ask.
---

Rewrite the user's rough ask. Before writing, run `pbi kb find` for each noun that might be a table, column or measure, and read the folder names of the open project's model. Never ask which platform; it is Power BI.

Output exactly these sections, in this order:

## Goal
## Targets
## Data fields
## Steps
(numbered)
## Done
## Ask me first

Rules:
- A probable typo becomes an `Ask me first` question. Example: "chat" becomes "chart or the Q&A visual?".
- If an existing measure covers a step, the step says "reuse `[Measure]`".
- Put only what you cannot find in the KB or model under `Ask me first`.

End with: `Reply "go" to run it, or edit it.`

Do nothing else until the user replies.
