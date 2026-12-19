# Requirements

One `REQ-###.md` per requirement is the source of truth. Change it only through `pbi req` (or /pbi-req).

| Path | What | Edit by hand? |
|---|---|---|
| `REQ-###.md` | frontmatter + Original request (verbatim) + Interpretation (AI) + Acceptance criteria + History | no, use `pbi req change` |
| `audit.jsonl` | append-only, hash-chained event log (`pbi req validate` checks it) | never |
| `INDEX.md`, `DASHBOARD.md`, `export/` | generated from the REQ files; never read back as truth | never |
| `inbox/` | drop .md, .txt, .csv or .xlsx here; `pbi req import` proposes entries | yes |
| `processed/` | originals moved here unmodified after import | no |
| `impact/IMPACT-###.md` | impact analysis when a change modifies, supersedes or conflicts with a REQ | decision only |

Decisions and open items for the project stay in `../NOTES.md`.

## Rules

1. Propose first: show the draft (new / enhances / modifies / conflicts with / supersedes REQ-x) and write after the user confirms.
2. Never overwrite: a change bumps `version`, keeps the old text under History and logs an event.
3. Statuses: New, Under Analysis, Approved, In Progress, Implemented, Tested, Completed, Deprecated. Approved, Implemented, Tested and Completed need `evidence` (commit, PR, test result or the user's explicit approval).
4. IDs come from `pbi req add`. Relations (frontmatter, comma-separated REQ ids): depends_on, enhances, modifies, conflicts_with, supersedes, blocks, related_to. `hold` is blocked or deferred.
5. Traceability: `pbi req link REQ-x --branch --pr --commit --test --release`.
6. Optional `external_ref` / `external_url` (ADO, Jira, any tracker) detect duplicates on re-import. No tracker sync, no credentials, ever.
