---
version: 1
slug: "templates-board-html"
primary_target: "templates/board.html"
related_targets: []
---

# Surface: getPbiWright board (templates/board.html)

Scope: workspace board and global board, one template. Mode: operate.
Audience: solo Power BI consultant (daily glance), other consultants (OSS), client via --client copy.
Task: know the one next action; see delivery state, traceability and evidence; show a client a defensible status.
Constraints: one offline file, data injected as JSON; live when served by `pbi board --open` (127.0.0.1 only), read-only otherwise; status never colour-only, light and dark, no client data on the global board.

## Direction contract

FORM: Delivery Line (metro line diagram and service-status board). seed:c255f96b73ae5714
THESIS: All work travels one line from New to Completed; trouble reads as a service disruption. Refuses the grid of identical KPI cards plus a donut chart.
OWN-WORLD: Navy shell header (#13202b), cool ground (#f3f5f7 light / #0e161d dark), work line teal (#0f7b8a), client-visible amber (#b8740f, marker only), disruption red (#c8372d). Thick line strokes, station roundels, REQ chips sitting on stations. State by fill: hollow ring = new, solid = active, hatched = blocked/awaiting, check = done. Tabular monospace numerals everywhere.
STORY: One sentence names the next thing and its button; the slim delivery line says where everything is; the list groups work by what it needs; the panel beside it holds the detail, the actions and the new-requirement form; Insights holds the analysis.
SIGNATURE: The delivery line panel: one line of all work over 8 stations (work is work: no client/developer split, user decision 2026-12-19), clickable stations filter the work table; disruption markers on blocked items.
RAISES: from labanotation, fill encodes state; from ikeda, tabular monospace numerals at data density.
RISK: The line turns decorative if stations are not real filters.
