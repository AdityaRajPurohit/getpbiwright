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
Constraints: offline single file, data injected as JSON, status never colour-only, light and dark, no client data on the global board.

## Direction contract

FORM: Delivery Line (metro line diagram and service-status board). seed:c255f96b73ae5714
THESIS: All work travels one line from New to Completed; trouble reads as a service disruption. Refuses the grid of identical KPI cards plus a donut chart.
OWN-WORLD: Navy shell header (#13202b), cool ground (#f3f5f7 light / #0e161d dark), work line teal (#0f7b8a), client-visible amber (#b8740f, marker only), disruption red (#c8372d). Thick line strokes, station roundels, REQ chips sitting on stations. State by fill: hollow ring = new, solid = active, hatched = blocked/awaiting, check = done. Tabular monospace numerals everywhere.
STORY: Glance header and next action strip; KPI row says how much; the delivery line says where everything is; matrices say what touches what and what is proven; tables give the detail.
SIGNATURE: The delivery line panel: one line of all work over 8 stations (work is work: no client/developer split, user decision 2026-12-19), clickable stations filter the work table; disruption markers on blocked items.
RAISES: from labanotation, fill encodes state; from ikeda, tabular monospace numerals at data density.
RISK: The line turns decorative if stations are not real filters.
