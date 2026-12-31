# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- Solo Power BI consultants and developers who work on PBIP/TMDL models with an AI agent (Claude Code, Cursor, Codex). They check the board between tasks to see what needs them next. They often have little attention to spare, so a glance must answer "what now?".
- Open-source users: other Power BI developers who install getPbiWright for their own client work.
- Secondary: the consultant's client, who sees a `--client` copy (no sessions, cost or tokens) in a status call or as a screenshot.

## Product Purpose
getPbiWright is a lean agent mode for Power BI work: rules, hooks, a `pbi` CLI and a requirements registry. The board shows delivery state for one workspace (which requirements are open, blocked, ready to check or publish, or missing evidence; what was done this week and what the client can see of it; which model objects each requirement touches). A global board shows sessions, time and cost across workspaces. Success means the consultant always knows the next action and can show a client a defensible, traceable status.

## Positioning
Requirements, fixes and model objects are traced in one hash-chained audit log that the agent keeps up as a side effect of the work. What someone asked for, the work done for it and additional works are kept apart. Approval and evidence are optional; the board shows what is missing and never blocks. Work that changes something the client sees is flagged.

## Operating Context
- Generated locally by `pbi board` or by the Claude Code band after every turn. `pbi board --open` (and the band's Board button) opens the live board: a small server on 127.0.0.1 only, so the page can save. Without it the same page opens from disk as a read-only snapshot. Both work offline: no CDN, no external fonts, nothing leaves the computer.
- Workspace boards hold client data and live in the gitignored `.getpbiwright/` folder. The global board must never show requirement titles, task names or object names.

## Capabilities and Constraints
- Requirement statuses: New, Under Analysis, Approved, In Progress, Implemented, Tested, Completed, Deprecated. The board shows them as four steps: To do, Doing, Check and publish, Done; Deprecated reads as Dropped.
- Holds: blocked, deferred. Priority: Must, Should, Could, Won't. Kind: feature, fix, improve, refactor, perf, cleanup.
- Trace links: branch, PR, commit, test, release. Evidence is a free-text note.
- The live board writes through the same functions as `pbi req` (IDs, lock, credential check, audit log): new requirement, change, move, approve, hold, proof, impact decision, inbox files. The snapshot, the client copy and the global board are read-only.
- Model health (`pbi audit`) shows on the Insights tab of the live board.
- The Releases tab, shown only when a project has publish stages, has a grid of reports by stage, waiting lists and the publish history. Its form writes down a publish that already happened. States are words: Recorded, Already there, Failed, Unknown. Recorded never means the workspace was checked.

## Brand Commitments
Name: "getPbiWright, by getDataWright". The board has its own neutral, tool-grade look; the brand appears only as the name. It does not reuse the getDataWright site styling.

## Evidence on Hand
No real client data may appear in the repository, fixtures or screenshots. Use synthetic demo data only (`tests/no-client-data.test.js` enforces this).

## Product Principles
1. One next action beats a wall of numbers.
2. Requests first: work done for a request sits inside it, Additional Works have their own section, internal work stays off the board. Missing proof is shown, never blocking.
3. Client data stays on the machine; anything shared or global is count-only.
4. Plain words over registry jargon: hold, change_state and audit chain each get a one-line meaning.

## Accessibility & Inclusion
Status is never shown by colour alone (always text or shape too). Light and dark themes. Keyboard-reachable filters and tiles.
