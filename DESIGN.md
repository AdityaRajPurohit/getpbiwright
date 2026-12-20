---
name: getPbiWright board
description: Offline delivery board for a Power BI consultant; every piece of work rides one line from New to Completed.
colors:
  shell-navy: "#13202b"
  shell-ink: "#ffffff"
  shell-dim: "#a9b8c4"
  ground: "#f3f5f7"
  surface: "#ffffff"
  ink: "#13202b"
  ink-2: "#4f5d6a"
  mute: "#6b7682"
  rule: "#dde2e7"
  rule-2: "#eef1f4"
  line-teal: "#0f7b8a"
  visible-amber: "#b8740f"
  disruption-red: "#c8372d"
  clear-green: "#1f7a4d"
  shell-navy-dark: "#0a1117"
  ground-dark: "#0e161d"
  surface-dark: "#15202a"
  ink-dark: "#e3e9ee"
  ink-2-dark: "#a3b1bc"
  mute-dark: "#8595a2"
  rule-dark: "#26343f"
  rule-2-dark: "#1c2832"
  line-teal-dark: "#3fb3c2"
  visible-amber-dark: "#e3a04a"
  disruption-red-dark: "#ef6a5e"
  clear-green-dark: "#5cc98f"
typography:
  brand:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, -apple-system, Helvetica Neue, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    letterSpacing: "0.01em"
  title:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, -apple-system, Helvetica Neue, sans-serif"
    fontSize: "15px"
    fontWeight: 600
  body:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, -apple-system, Helvetica Neue, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
  table:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, -apple-system, Helvetica Neue, sans-serif"
    fontSize: "13px"
    fontWeight: 400
  label:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, -apple-system, Helvetica Neue, sans-serif"
    fontSize: "12px"
    fontWeight: 600
  kpi-figure:
    fontFamily: "JetBrains Mono, ui-monospace, Cascadia Mono, Consolas, monospace"
    fontSize: "28px"
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: "-0.02em"
    fontFeature: "tnum"
  station-count:
    fontFamily: "JetBrains Mono, ui-monospace, Cascadia Mono, Consolas, monospace"
    fontSize: "16px"
    fontWeight: 600
    fontFeature: "tnum"
  numeral:
    fontFamily: "JetBrains Mono, ui-monospace, Cascadia Mono, Consolas, monospace"
    fontSize: "11px"
    fontWeight: 400
    fontFeature: "tnum"
rounded:
  tick: "2px"
  chip: "3px"
  control: "4px"
  panel: "6px"
  pill: "999px"
  roundel: "50%"
spacing:
  hairline-gap: "3px"
  xs: "6px"
  sm: "8px"
  md: "12px"
  panel-x: "16px"
  page-gap: "16px"
  page-x: "28px"
components:
  shell-header:
    backgroundColor: "{colors.shell-navy}"
    textColor: "{colors.shell-ink}"
    padding: "14px 28px"
  theme-switch:
    textColor: "{colors.shell-dim}"
    rounded: "{rounded.control}"
    height: "30px"
    padding: "0 12px"
  theme-switch-active:
    backgroundColor: "{colors.shell-ink}"
    textColor: "{colors.shell-navy}"
    height: "30px"
    padding: "0 12px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
  kpi-tile:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.kpi-figure}"
    padding: "14px 16px 16px"
  kpi-tile-hover:
    backgroundColor: "{colors.rule-2}"
  roundel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.roundel}"
    size: "28px"
  roundel-solid:
    backgroundColor: "{colors.line-teal}"
    rounded: "{rounded.roundel}"
    size: "28px"
  req-chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.line-teal}"
    typography: "{typography.numeral}"
    rounded: "{rounded.chip}"
    padding: "1px 6px"
  req-chip-disrupted:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.disruption-red}"
    typography: "{typography.numeral}"
    rounded: "{rounded.chip}"
    padding: "1px 6px"
  client-visible-tag:
    textColor: "{colors.visible-amber}"
    rounded: "{rounded.chip}"
    padding: "0 5px"
  filter-input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "32px"
    padding: "0 10px"
---

# Design System: getPbiWright board

## Overview

**Creative North Star: "The Delivery Line"**

The board reads like a metro line diagram crossed with a service-status board. Every piece of work rides one teal line, "All work", from New to Completed over eight stations, and trouble reads as a service disruption in red. Work is work: there is no separate client or developer line, list or count. A navy shell header carries identity and integrity (audit chain), the cool ground below carries the work. Built from seed c255f96b73ae5714.

It is a working instrument, dense and quiet: flat white panels on a cool ground, hairline rules, one sans for words and one tabular monospace for every count, id, date and cost. Teal is the line and the focus; amber flags only work the client will see (a changed number, filter, page or access rule); fill names state. Nothing is decorative: every station, KPI tile and matrix cell is a filter that lists the work behind it.

The same template serves three readers: the consultant (workspace board), a client (`--client` copy) and the cross-workspace global board, which shows counts only.

**Key Characteristics:**
- One teal line over eight stations, with roundels whose fill encodes state.
- Tabular monospace numerals for every figure and identifier.
- Flat panels, 1px rules, no shadows; depth comes from the navy shell against the ground.
- Status is never colour alone: ring, solid, hatch and check carry it.
- Light and dark are both first-class; the OS setting rules until the Light/Dark switch stores a choice.

## Colors

A cool, low-chroma navy and grey world with three signal hues: teal for the line, amber for client-visible work, red for disruption. (CSS custom properties keep their build names: `--client` is the line teal, `--dev` the client-visible amber.)

### Primary
- **Line Teal** (line-teal, `--client`): the "All work" line, roundels and chips, the matrix intensity tint (12% to 72%), pressed filter wash (`client-soft`, 12% alpha), focus ring, selection, link buttons, evidence and traceability squares, activity and session-time heat cells, the next-action marker for ordinary next steps.

### Secondary
- **Client-Visible Amber** (visible-amber, `--dev`): only the "client-visible" outline tag in the Work table and the "n visible" tag in the sessions and global workspace tables. Light mode uses the darker #b8740f for text contrast.

### Tertiary
- **Disruption Red** (disruption-red): blocked or deferred chips and roundels, the Blocked KPI figure, the hatched corner mark on matrix cells, hold labels, the "Fix first" next-action strip (with `bad-soft` wash), broken audit chain. Never used for anything that is not trouble.
- **All-Clear Green** (clear-green): only the border and marker of the next-action strip when nothing needs doing.

### Neutral
- **Shell Navy** (shell-navy): header background; also the light-mode ink colour, so the page text and the shell are one hue. It is the text colour of the pressed Light/Dark segment.
- **Shell Ink / Shell Dim**: shell text and the pressed Light/Dark segment fill; secondary shell text (generated time, unpressed theme segment).
- **Cool Ground** (ground): page background below the shell.
- **Panel White** (surface): every panel, KPI strip, chip and input fill.
- **Ink / Ink-2 / Mute**: primary text, secondary text (panel captions, column heads, KPI labels, kind tags), zero counts and axis labels.
- **Rule / Rule-2**: panel borders and header rules; table row rules, hover wash and empty heat cells.

Dark mode swaps every neutral and lifts the three signal hues (see the `-dark` tokens); it is set by `data-theme="dark"` or by `prefers-color-scheme: dark` when no explicit choice is stored.

### Named Rules
**The Line and Signal Rule.** Teal is the line: it marks work and focus, nothing else. Amber means one thing only: this work changes something the client can see. Work is never split or coloured by who asked for it; a new surface adds no second line, owner colour or owner filter.
**The Disruption Rule.** Red appears only where something is stuck or broken, and always with a hatch or warning shape beside it.

## Typography

**Body Font:** Segoe UI Variable Text (with Segoe UI, system-ui, -apple-system, Helvetica Neue, sans-serif)
**Numeral Font:** JetBrains Mono (embedded, with ui-monospace, Cascadia Mono, Consolas as fallback), always with tabular figures

**Character:** a plain system sans for words and a system mono for figures, so columns of counts, ids and dates line up like a departure board. No display face; the largest type is the 28px KPI figure. The mono is JetBrains Mono (SIL OFL 1.1), a Basic Latin subset in 400 and 600 embedded as base64 in templates/board.html; see THIRD_PARTY_NOTICES.md.

### Hierarchy
- **Brand** (700, 16px, 0.01em): "get*Pbi*Wright" in the shell; the middle word is a light teal.
- **Title** (600, 15px): panel headings.
- **KPI figure** (mono 600, 28px, 1.1, -0.02em): the six tile values.
- **Station count** (mono 600, 16px): count under each roundel; zero counts drop to 400 in Mute.
- **Body** (400, 14px, 1.45): page default, next-action text.
- **Table** (400, 13px): table cells and the glossary.
- **Label** (600, 12px): column heads, station names, buttons, theme switch; captions and KPI sub-lines are 12px 400 in Ink-2, KPI labels 11.5px, kind tags 11px 400 in Ink-2, the client-visible tag 11px 600.
- **Numeral** (mono, 11-12px): REQ chips, ids (`rowh`, mono 600), dates, model object names, costs.

### Named Rules
**The Tabular Rule.** Every number, requirement id, date, duration, cost and model object is set in the mono with `tabular-nums`. Words stay in the sans.

## Layout

A single centred column (max 1600px, 16px gap, 28px side padding) in a fixed story order: next-action strip, KPI strip, delivery line, then paired panels (status x priority beside traceability; evidence coverage beside activity), the Work table, sessions (consultant only), plain-words glossary, footer.

- **Delivery line grid:** a 220px sticky label column ("All work", item count) plus eight stations at `minmax(96px, 1fr)`, minimum 1000px wide; the panel scrolls sideways rather than squeezing stations.
- **Panels:** header row 12px 16px with a hairline under it; body 14px 16px.
- **KPI strip:** one bordered strip of six equal tiles divided by 1px rules, not six cards.
- **≤1100px:** KPIs go to 3 columns; paired panels stack to one column.
- **≤640px:** page and shell padding drop to 12px; KPIs go to 2 columns; the line's label sits above the line as a full-width row, stations fixed at 84px (672px minimum, scrolls); search input goes full width; the heatmap stacks; the next-action strip wraps.
- **Print:** the theme switch and table tools hide; ground turns white.

## Elevation & Depth

Flat. There are no shadows anywhere. Depth comes from three tonal layers: navy shell, cool ground, white panels with a 1px rule. Interactive state is shown by tint (Rule-2 hover wash, teal 12% pressed wash), never by lift.

### Named Rules
**The Flat Board Rule.** Panels sit on the ground with a hairline border; nothing floats. A new surface adds a panel, not a shadow.

## Shapes

Small, firm corners: 2px for matrix squares and heat cells, 3px for chips, tags and state markers, 4px for buttons, inputs, the theme switch and the audit-chain badge, 6px for panels and the KPI strip. The only round shapes are the station roundels and the shell pills; roundness is reserved for those. Lines are thick straight bars (7px on the delivery line, 6px in the line key) with no curves.

## Components

### Shell header
Navy band, wrapping flex row: brand, workspace name, optional pills (agent level, "Client view"), project select, then generated time, audit-chain badge (green outline with check, or red fill with warning triangle when broken) and the Light/Dark switch. Selects are 32px tall, 4px corners, white 33% outline.

### Light/Dark switch
A two-segment group (`role="group"`, `aria-label="Theme"`) in the shell, on both the workspace and global boards: white 33% outline, 4px corners, 30px segments in 12px 600. Unpressed segments are Shell Dim and brighten to Shell Ink on hover; the pressed segment (`aria-pressed="true"`) is Shell Ink fill with navy text. The choice is stored in `localStorage` under `pbi-board-theme`; with nothing stored the OS setting rules and the switch reflects it.

### Next-action strip
One bordered row: a 16px state marker (hatched for broken/blocked/waiting), a bold lead word ("Fix first", "Next", "Tell the client", "All clear") and the action text. Broken or blocked turns the border and lead red over a faint red wash; clear turns the border green.

### KPI tiles
Six buttons in one strip: Open work, Awaiting approval, Blocked, Missing proof, Done this week (sub-line: n client-visible) and Time & cost this week (client view: Completed). Each has a label, 28px mono figure and sub-line. Hover is the Rule-2 wash; pressed (`aria-pressed`) is the teal wash; the Blocked tile turns its figure red and carries a small hatched marker. Clicking filters the Work table and scrolls to it. Global-board tiles are static (no hover, default cursor).

### Station roundels (signature)
28px circles with a 4px teal ring, sitting on the line bar:
- **Ring** (white fill): nothing at this station yet.
- **Solid** (teal fill): work at this station.
- **Hatch** (red ring, 45-degree red and surface stripes): something here is blocked or deferred.
- **Done** (teal fill with a white check): Completed.
Each station is a button; hover washes Rule-2, pressed washes teal. The same roundel at 14px (2.5px ring) is the status badge in tables, and at 18px in Ink-2 in the legend, which always appears under the line.

### REQ chips
Mono 11px id in a 1px teal outline on white, 3px corners, up to three per station (stuck ones first) plus a dashed "+n" chip. A disrupted chip is red, bold, with a small hatched square and the word "blocked" or "deferred".

### Matrices
- **Status x priority:** count cells 36px tall, tinted teal by intensity (12% to 72%), white text above ~45%; a hatched red corner mark flags stuck items; each cell is a filter button.
- **Traceability and evidence:** 13px teal squares when present, dashed Mute outline when missing; screen-reader text says yes or missing.

### Activity
One strip, "All work": registry events per day over 12 weeks, 11px cells in 7 rows, teal at opacity 0.25 to 1 by volume, Rule-2 when empty.

### Work table and panels
White panel, 6px corners, 1px rule; heads 12px 600 Ink-2 with a rule under them; rows 7px 10px with Rule-2 separators. The title cell carries an Ink-2 kind tag and, when it applies, the amber "client-visible" outline tag. Filter inputs and selects are 32px, 4px corners, rule outline.

### Client view
The `--client` copy keeps the same structure but drops the Sessions panel, the time/cost KPI (replaced by "Completed: delivered in total") and the agent-level pill, adds a "Client view" pill, and speaks to the client: "waiting for your yes", "on hold", "Note" instead of "Tell the client".

## Do's and Don'ts

### Do:
- **Do** encode every state twice: roundel fill (ring, solid, hatch, check) plus words or a hatch, never colour alone.
- **Do** make every station, KPI tile and matrix cell a real filter with `aria-pressed` and a full `aria-label`.
- **Do** set every figure, id, date and cost in the tabular mono.
- **Do** keep the global board to counts only; no titles, task names or model objects leave a workspace.
- **Do** honour `prefers-reduced-motion` (all transitions off, scrolls become instant) and print (tools hidden, white ground).

### Don't:
- **Don't** split work into client and developer lines, lists, counts or colours.
- **Don't** use amber for anything except client-visible work, or red for anything that is not blocked, deferred or broken.
- **Don't** replace the line with a grid of identical KPI cards plus a donut chart.
- **Don't** add shadows or floating cards; depth is the shell, the ground and the hairline.
- **Don't** show sessions, cost, tokens or the agent level in the client view.
