---
name: pbi-req
description: Capture a requirement or change into projects/<P>/requirements/ (from chat, a pasted ADO/Jira story, or files in requirements/inbox/). Use when the user states a requirement, pastes a work item, or types /pbi-req.
---

Requirements live in `projects/<P>/requirements/`. One `REQ-###.md` per requirement is the truth. `INDEX.md`, `DASHBOARD.md` and any export are generated; never edit or trust them. `audit.jsonl` is append-only: never touch it by hand.

1. Find the project `<P>` (ask if there are several). Read `projects/<P>/requirements/INDEX.md` and open the REQ files that look related.
2. For a pasted story or files in `inbox/`: run `pbi req import [file] --project <P>`. It only prints proposals (duplicates by external_ref and similar text, changes to an existing external_ref).
3. Show the user a draft and wait for "yes":
   - Kind: new / enhances REQ-x / modifies REQ-x / conflicts with REQ-x / supersedes REQ-x / duplicate of REQ-x.
   - Title, the user's words verbatim (Original request), your Interpretation (AI), Acceptance criteria.
   - If anything is ambiguous, ask instead of guessing.
4. After "yes", write the draft to `.getpbiwright/drafts/<name>.md` with the sections `## Original request`, `## Interpretation (AI)`, `## Acceptance criteria`, then:
   - New: `pbi req add --project <P> --title "<title>" --source chat|paste|ado|jira --draft <file> [--external-ref <id> --external-url <url>] [--set enhances=REQ-x] --session <id>`
   - Change: `pbi req change REQ-x --project <P> --reason "<why>" --draft <file> [--set modifies=REQ-y] --session <id>`
   - Import: `pbi req import [file] --project <P> --apply` (moves the original to `processed/`).
   The session id is in the SessionStart line. Add `--approved --evidence "<the user's words>"` only when the user explicitly approved the wording.
5. When add or change sets modifies, supersedes or conflicts_with, pbi creates `impact/IMPACT-###.md` and says so. Show it to the user. Add model/report objects only when the user names them: `pbi req impact IMPACT-### --objects "Sales[Margin], Overview page"`. The decision is the user's: `pbi req impact IMPACT-### --decision "<their words>"`. A decision never approves the change.
6. Status: `pbi req status REQ-x "In Progress"`. Approved needs `--evidence` (the user's explicit approval). Other statuses take `--evidence` when you have it (commit, PR, test result); never invent status or evidence. Link work with `pbi req link REQ-x --pr <url> --commit <sha>`.
   Report or model work already done: `pbi req log "<what and why>" --for REQ-x --kind fix --objects "Sales[Margin]"` records it in one step, inside that request. Leave out `--for` when nobody asked for it (a wider filter, a tidier page): it is listed under Additional Works. Never log effort sheets, notes, documents or scripts.
   When the request is about one report page, put `Page: <page name>` on its own line in the Interpretation, with the same name each time: the board groups by it.
   Put questions for the user under `Open questions:` in the Interpretation, one `- ` line each; when answered, start the line with `- Resolved`. The board lists requests with an open question last.
7. Run `pbi req validate` and reply with one line: what was captured (REQ ids) and the next action.

Never store credentials or tokens in a requirement, a draft or the audit log.
