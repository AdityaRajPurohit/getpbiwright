# Lean Power BI suite — design

Name: **getPbiWright** (repo + npm package `getpbiwright`, by getDataWright; promoted at getdatawright.com). CLI command stays `pbi`. Name checked free on npm and GitHub 2026-12-17.
Status: draft for approval · 2026-12-17

## 1. Intent

A public, MIT-licensed repo that any Power BI / Fabric developer, beginner or expert, clones or installs and is productive in minutes. It does for Power BI what Ponytail does for code: the agent makes the smallest change that fully works, reuses what exists, and remembers what it learned.

Why: in real client work (4 report projects) the agents kept
- creating a new table for a column that already existed on another table,
- writing a new SQL query when an existing view already answered it,
- over-complicating simple logic (DAX and one-off Python scripts),
- re-troubleshooting the same gotcha in every project because findings stayed in one project's notes.

## 2. Goals, non-goals, anti-goals

**Goals**
1. A "lean Power BI" mode (rules + skills) for every agent Ponytail supports; richest in Claude Code.
2. A self-improving, private, per-workspace knowledge base (KB) that every session reads before building and writes to when it learns something.
3. One install that also brings Microsoft's Power BI authoring skills and modeling/Fabric MCP, always at latest.
4. A standard project folder structure and a CLI that automates the repetitive tasks.

**Non-goals**
- Re-implementing Microsoft's MCP servers or authoring skills.
- A GUI. Everything is files, CLI and agent commands.
- Hosting or syncing anyone's KB. It stays on their disk / their own private repo.

**Anti-goals (failure even if it works)**
- Any client fact (table names, column meanings, queries, numbers) ever written into the plugin install folder or the public repo.
- A second runtime (Python) required to use it.
- Copying Ponytail's or Microsoft's files instead of writing our own / depending on theirs.
- Rules so strict they block legitimate new tables (a real new fact or dim is fine; a duplicate is not).

## 3. Constraints

- Runtime: **Node ≥ 22 only** (Microsoft Fabric MCP requires 22+; already needed for `npx` MCPs). No Python. No native deps.
- Windows first-class (PowerShell and Git Bash), macOS/Linux supported.
- Power BI files: PBIP with TMDL (model) and PBIR (report). PBIX is out of scope (it is a zip of binary model; tell users to save as PBIP).
- Database access is **read-only** by rule: `pbi db` refuses DDL/DML.
- Power BI Desktop rewrites files on save; every edit tool re-reads before writing and diffs after.
- License MIT. Credit "inspired by Ponytail (Dietrich Gebert)" in README as courtesy.

## 4. Approaches considered (picked: A)

| | Approach | Trade-off |
|---|---|---|
| **A ✅** | **Node only.** Hooks, CLI, audits, installer all in Node. | One runtime for users (Node is already needed for MCP). The client project's Python checks get rewritten (~1 day). |
| B | Node + Python | Existing scripts port as-is, but beginners install and maintain two runtimes. |
| C | Markdown only | Simplest install, but no audit, no auto-capture, no automation: fails goal 4. |

Agent coverage picked: **every agent Ponytail supports**, extra features in Claude Code.

## 5. What the user gets

### 5.1 Install

```
# Claude Code (full features)
/plugin marketplace add <owner>/getpbiwright
/plugin install getpbiwright@getpbiwright
# then, in any folder:
/pbi-init            → creates a workspace here (asks for client/workspace name)

# Any agent (rules + CLI)
npx getpbiwright install --agent cursor|windsurf|copilot|codex|gemini|kiro|cline|opencode|qoder|...
npx getpbiwright init    → creates a workspace in the current folder
```

`getpbiwright`'s marketplace.json lists Microsoft's `powerbi-authoring` plugin (source: `microsoft/skills-for-fabric`) as a second entry, so one marketplace add brings both. The installer for non-Claude agents writes the agent's MCP config with `npx -y @microsoft/powerbi-modeling-mcp@latest --start` (and the Fabric MCP, same `@latest` pattern; exact package name verified at build time). `@latest` on every launch **is** the auto-update. `pbi doctor` reports installed vs latest versions of Node, getpbiwright, the MCPs and Microsoft's plugin.

### 5.2 Workspace and project folder structure (deliverable 1)

A **workspace** = one client or one organisation. The user's own folder, ideally their own private git repo. Never inside the plugin.

```
<Client> Power BI\                 ← workspace root
├── pbi-workspace.json             ← marker + settings (name, db connection *name* only, mode level)
├── AGENTS.md / CLAUDE.md          ← generated: "read kb/INDEX.md first", workspace rules
├── kb\                            ← private self-improving KB (5.3)
├── projects\
│   ├── _template\                 ← copied by `pbi new`
│   └── <Report Name>\
│       ├── NOTES.md               ← project state, decisions, open items, next step
│       ├── model\<Name>.SemanticModel\   ← the semantic model PBIP (TMDL)
│       ├── report\<Name>.Report\         ← thin report PBIP (PBIR), bound to the model
│       ├── requirements\          ← mockups, emails, sign-offs
│       └── sql\                   ← queries this project needs (also indexed into kb)
├── theme\                         ← org theme JSON + assets
└── _archive\                      ← superseded material; never delete, move here
```

Separate model and thin report is the default (matches the proven layout of a real client project).
Credentials never go in `pbi-workspace.json`; connection strings come from env vars or the user's own secret store.

### 5.3 Knowledge base (deliverable 2)

**Two layers**

| Layer | Where | Contents | Who writes |
|---|---|---|---|
| Pattern library | public repo `patterns/` | generic rules: "dim for a column already on the fact is waste", "auto date/time off", "USERELATIONSHIP for a second date", "guard DIVIDE"… Seeded from the scrubbed modeling rules from a real client (15+). | maintainers + PRs |
| Workspace KB | `<workspace>/kb/` | client facts: tables, columns, what a column really means, which view to use and why, measure definitions, gotchas | agents automatically + user |

**Workspace KB format**: one fact per Markdown file, frontmatter + short body. Grep-able, diff-able, mergeable in git.

```
kb/
├── INDEX.md                 ← generated by `pbi kb index`: one line per fact, grouped by type
├── schema/                  ← generated by `pbi db schema`: one file per table/view with columns
└── facts/
    └── 2026-12-17-stage-from-vw-opportunity.md
```

```markdown
---
type: column-meaning | use-this-source | measure | gotcha | rule | decision
subject: vw_Opportunity.StageName      # table.column, view, or measure name
source: query kb/... | file projects/X/... | user
project: Originator Performance
verified: 2026-12-17
---
Use vw_Opportunity.StageName, not Opportunity.Stage: the raw table keeps stale stages after reopen.
```

**Recall**: the mode rules say "before creating a table, column, query or measure, search `kb/` and the model for an existing one". `pbi kb find <term>` searches INDEX, schema and facts. In Claude, a UserPromptSubmit hook injects matching KB lines for table/column/measure names it sees in the prompt (cap: 10 lines).

**Capture**
- Mechanical (all agents via CLI): `pbi db query` and `pbi db schema` write/refresh `kb/schema/` automatically.
- Judgement (Claude): `/pbi-wrap` asks the agent to list findings not yet in the KB and writes them as fact files. A Stop hook nudges once per session if the session ran `pbi db` or edited TMDL and nothing was written to `kb/facts/`.
- Other agents: their rules file says to write a fact file when they learn something, and `pbi kb add` makes that one command.
- Dedup: `pbi kb add` refuses an exact `subject`+`type` duplicate and offers to update `verified` instead.

**Promotion**: `pbi kb promote <fact>` prints a scrubbed draft (client names, table names, numbers replaced by placeholders) for the user to open as a PR against `patterns/`. Never automatic, never sent anywhere by the tool.

### 5.4 Lean Power BI mode (the "Ponytail for Power BI" rules)

One source file `rules/getpbiwright.md`, copied into each agent's format by `npm run build:rules`; `npm test` fails if a copy drifts. Core rules, in order (take the first that works):

1. Does it need to exist? Name what you skipped.
2. Already in the model? Use the existing column/measure. A dim table for a column already on the fact is waste unless it is a conformed dimension shared by ≥2 facts.
3. Already in the KB or source? Use the existing view/query; don't write a new one for the same grain and filter.
4. Built-in Power BI feature (field parameter, calculation group, built-in visual) before custom DAX tables or Python.
5. Simplest DAX that is correct on blanks and single-member populations.
6. Never cut: correct relationships/filter paths, RLS, refresh safety, the user's requirement.

Levels: `lite` (advise only), `full` (default), `strict` (refuses a new table/query until KB + model search is shown).

### 5.5 Claude Code commands (richest tier)

| Command | Does |
|---|---|
| `/pbi [lite\|full\|strict\|off]` | mode on/off, level |
| `/pbi-prompt <rough ask>` | rewrites into: goal, targets, steps, Done, Ask-me-first. Grounds names in KB + open PBIP, flags probable typos ("chat" → chart?) as questions, never asks what is known (platform is Power BI). Shows the rewrite and waits for `go` or edits. |
| `/pbi-save` | writes `projects/<P>/NOTES.md` state block: done, in progress, decisions, next step |
| `/pbi-wrap` | `/pbi-save` + KB capture (5.3) + appends a 3-line entry to `projects/<P>/LOG.md` |
| `/pbi-audit` | runs `pbi audit` and explains findings in lean terms |
| `/pbi-init`, `/pbi-new <name>` | workspace / project scaffolding |
| `/pbi-doctor` | versions + auto-update status |

Hooks: SessionStart (activate mode, show KB size, detect workspace), UserPromptSubmit (mode switches + KB recall), Stop (capture nudge). Status line: `pbi full · KB 142 · +3 this session`.

Other agents get the same commands where their format supports custom commands (Gemini `.toml`, OpenCode `command/`, OpenClaw skills); elsewhere the rules file describes them as phrases ("save state", "wrap up").

### 5.6 CLI `pbi` (deliverable 4: automation)

Chosen from what a real client project did repeatedly by hand (20+ one-off scripts in one project):

| Command | Replaces |
|---|---|
| `pbi audit [path]` | unused tables/columns, dim duplicating a fact column, auto `LocalDateTable_*`, bidirectional / many-to-many without note, measures duplicating a KB measure, unguarded DIVIDE. Output: list with file:line, exit 1 on errors (CI-friendly). |
| `pbi edit <op>` | PBIR edits: add page, add visual from a known-good shape, tooltip, interaction toggle, slicer. Re-reads before write, sha256 before/after, refuses if Desktop has the file open (lock check). |
| `pbi shot <page>` | screenshot a report page for visual checks (via Desktop or Playwright on the published report; method chosen at build) |
| `pbi db schema / query` | read-only SQL; schema → `kb/schema/`; refuses non-SELECT. Driver: `mssql` (Azure SQL / SQL Server) first. |
| `pbi new`, `pbi init`, `pbi kb …`, `pbi doctor`, `pbi install` | scaffolding, KB, health, agent install |

## 6. Repo layout (the public repo)

```
getpbiwright/
├── rules/getpbiwright.md            ← single source of the mode rules
├── skills/                      ← pbi, pbi-prompt, pbi-save, pbi-wrap, pbi-audit, pbi-init… (SKILL.md each)
├── patterns/                    ← public pattern library (one rule per file, with bad/good example)
├── templates/workspace/         ← what `pbi init` / `pbi new` copy
├── cli/                         ← `pbi` (Node, no build step; plain ESM)
├── hooks/                       ← Claude hooks + per-agent hook JSON where supported
├── adapters/                    ← generated per-agent files (.cursor, .windsurf, .github, .kiro, …) — built, checked in
├── scripts/build-rules.js       ← copies rules/skills into adapters/
├── examples/                    ← sample PBIP (fake data) with planted waste for the audit to find
├── tests/                       ← node:test
├── .claude-plugin/              ← plugin.json + marketplace.json (incl. Microsoft powerbi-authoring)
├── README.md, INSTALL.md, LICENSE (MIT)
└── package.json                 ← bin: pbi
```

## 7. Decided by the user

- Public repo, for anyone; no client content.
- Private per-workspace KB created by the plugin in the user's folder; client facts only there.
- KB is self-improving: findings from one session (e.g. a SQL query revealing which column lives where and why) are saved for future sessions.
- All agents Ponytail supports; more features in Claude Code, including mode, improve-prompt, save state, wrap up (written fresh, not copied from crew).
- Improve-prompt output shape: goal, targets, data fields, steps, Done, Ask me first.
- Node-only runtime.
- Name: getPbiWright (aligned with the getDataWright brand; avoids "Power BI" trademark in the product name).

## 8. My calls (open to change)

- Workspace layout in 5.2, including separate model / thin report.
- KB as one-fact-per-file Markdown with frontmatter; grep search, no database or embeddings.
- Bundling Microsoft's plugin by marketplace reference + `@latest`, not by copying.
- Audit and automation list in 5.6, chosen from real client evidence.
- `pbi db` supports SQL Server/Azure SQL only in v1.
- `/pbi-prompt` waits for `go`.
- **Pattern seed source:** Claude (paid, allowed on client folders) reads the client project's `kb\standards\modeling.md` and `pbip-authoring.md` and writes scrubbed generic rules. No other agent gets that folder. Every pattern and the `examples/` PBIP use invented names and fake data; a test greps the repo for a denylist of client terms (kept outside the repo).
- **Audit severity:** errors (exit 1) only for objective findings: auto `LocalDateTable_*` / auto date/time on, bidirectional or many-to-many relationship without a `/// reason:` annotation, unguarded `/` division in a measure. Heuristic findings are warnings (exit 0): dim duplicating a fact column (dim's key+attribute columns all present on one fact and dim related to only that fact), measure duplicating a KB measure (normalised expression match), unused table/column (no reference in measures, relationships or report JSON). `--strict` promotes warnings to errors.
- **TMDL parsing:** small own parser in Node (indent-based: tables, columns, measures, relationships, annotations). No dependency. Fact = table on the many side of ≥1 relationship; conformed dim = one side to ≥2 facts.
- **Desktop safety:** no file lock exists, so `pbi edit` checks for a running `PBIDesktop` process with the project open (window title / command line) and refuses without `--force`; always sha256 before/after and prints the diff. v1 ops: add page, add visual from a shape in `patterns/shapes/`, toggle interaction. Tooltip and slicer ops come in v1.1 once shapes are captured.
- **Non-Claude capture:** the only guaranteed capture is mechanical (`pbi db …`, `pbi kb add`). Missed judgement capture on other agents is accepted in v1. KB scale target: up to ~2,000 facts; grep + INDEX is enough; no ranking step in v1.
- **Stop hook:** blocks the stop **once per session** with "record findings with /pbi-wrap or say 'none'", only when the session ran `pbi db` or edited TMDL and wrote no fact. Never again in that session.
- **Schema files:** `kb/schema/` is generated and fully overwritten by `pbi db schema`; header line says "generated, do not edit". Human notes go only in `kb/facts/`. `pbi kb stale` lists facts whose `subject` no longer exists in `kb/schema/`.
- **`pbi shot`:** v1 = Windows + Power BI Desktop (UI automation: open page, capture window). Without Desktop it exits with a clear message; nothing else depends on it.
- **Agent tiers:** all adapters are generated and format-checked in CI. Hand-verified in v1: Claude Code, Codex, Cursor, GitHub Copilot, Gemini CLI. The rest are marked "generated, community-tested" in INSTALL.md.

## 9. Left to the builder

- Exact Fabric MCP package name and each agent's MCP config format.
- UI automation details for `pbi shot`.
- Hook details per agent that supports hooks (Cursor, Copilot, Qoder, Codex).
