---
name: pbi-save
description: Write the current session state to projects/<P>/NOTES.md. Use when the user says save state or types /pbi-save.
---

The project `<P>` is the folder under `projects/` this session worked in. If there are several, ask which.

First log each report or model change this session made that is not yet logged: `pbi req log "<what and why>" --for REQ-x --objects "..."`. Leave out `--for` when nobody asked for it: it is then listed as Additional Works. Never log effort sheets, notes, documents or scripts; if nothing qualifies, log nothing. Add `--client-visible no` when only descriptions, annotations or `/// reason:` lines changed.

Then rewrite these four sections in `projects/<P>/NOTES.md` (keep the rest of the file):

## State
## Decisions
## Open items
## Next step

State = done and in progress. Be short. Reply with one line: what is saved and the next step, ending "Saved. Start a new session and say resume."
