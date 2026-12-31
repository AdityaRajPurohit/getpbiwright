---
name: getPbiWright board
description: Local board for a Power BI consultant; it names the one next thing, lists the work by what it needs, and saves new requirements.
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
  visible-amber: "#9c5f08"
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
  next-line:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, -apple-system, Helvetica Neue, sans-serif"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  station-count:
    fontFamily: "JetBrains Mono, ui-monospace, Cascadia Mono, Consolas, monospace"
    fontSize: "14px"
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
  button-primary:
    backgroundColor: "{colors.line-teal}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    height: "34px"
    padding: "0 14px"
  work-row:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    padding: "11px 16px"
  work-row-hover:
    backgroundColor: "{colors.rule-2}"
  roundel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.roundel}"
    size: "23px"
  roundel-solid:
    backgroundColor: "{colors.line-teal}"
    rounded: "{rounded.roundel}"
    size: "23px"
  client-visible-tag:
    textColor: "{colors.visible-amber}"
    rounded: "{rounded.chip}"
    padding: "0 5px"
  filter-input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "34px"
    padding: "0 10px"
---

# Design System: getPbiWright board

## Overview

**Creative North Star: "The Delivery Line"**

The board answers "what now?" first. One sentence names the next thing and carries its button. Under it, one teal line of four stations (To do, Doing, Check and publish, Done) shows where all work stands and filters it. Then the work itself, grouped by what it needs from the reader: Needs you, Blocked, Doing, To do (split by report page when the requests name one), Done this week, Additional Works, Later, Earlier. The line and the counts hold requests only. Additional Works (changes nobody asked for) show no id.

It is a working instrument, dense and quiet: flat white panels on a cool ground, hairline rules, one sans for words and one tabular monospace for every count, id, date and cost. Everything else (matrices, proof, activity, sessions, model health) sits on its own tab, Insights; publishing sits on Releases.

One template serves four readers: the live board (saves), the snapshot from disk (read-only), the `--client` copy and the global board (counts only).

**Key Characteristics:**
- One next thing in plain words, with the action that settles it.
- A list beside a panel: selecting work opens it in the right-hand panel, never in a modal.
- One teal line over four stations. The files keep eight statuses; the panel says the finer state in words ("built, not checked yet"), with roundels whose fill encodes state.
- Flat panels, 1px rules, no shadows. Light and dark are both first-class.

## Colors

A cool, low-chroma navy and grey world with three signal hues: teal for the line, amber for client-visible work, red for disruption. (CSS custom properties keep their build names: `--client` is the line teal, `--dev` the client-visible amber.)

### Primary
- **Line Teal** (line-teal, `--client`): the line, roundels, primary buttons, links, focus ring, selection, the selected row wash (12% alpha), matrix tint (8% to 35%), proof squares and activity cells.

### Secondary
- **Client-Visible Amber** (visible-amber, `--dev`): only the "client-visible" outline tag.

### Tertiary
- **Disruption Red** (disruption-red): stuck roundels, the reason a row is blocked, model errors, form errors, a lost connection and a broken audit log. Never used for anything that is not trouble.
- **All-Clear Green** (clear-green): only the marker of the next line when nothing needs doing.

### Neutral
- **Shell Navy** (shell-navy): header background; also the light-mode ink colour, so the page text and the shell are one hue. It is the text colour of the pressed Light/Dark segment.
- **Shell Ink / Shell Dim**: shell text and the pressed Light/Dark segment fill; secondary shell text (generated time, unpressed theme segment).
- **Cool Ground** (ground): page background below the shell.
- **Panel White** (surface): every panel, row and input fill.
- **Ink / Ink-2 / Mute**: primary text, secondary text (panel captions, column heads, kind tags), zero counts and axis labels.
- **Rule / Rule-2**: panel borders and header rules; table row rules, hover wash and empty heat cells.

Dark mode swaps every neutral and lifts the three signal hues (see the `-dark` tokens); it is set by `data-theme="dark"` or by `prefers-color-scheme: dark` when no explicit choice is stored.

### Named Rules
**The Line and Signal Rule.** Teal is the line: it marks work and focus, nothing else. Amber means one thing only: this work changes something the client can see. Work is never split or coloured by who asked for it; a new surface adds no second line, owner colour or owner filter.
**The Disruption Rule.** Red appears only where something is stuck or broken, and always with a hatch or warning shape beside it.

## Typography

**Body Font:** Segoe UI Variable Text (with Segoe UI, system-ui, -apple-system, Helvetica Neue, sans-serif)
**Numeral Font:** JetBrains Mono (embedded, with ui-monospace, Cascadia Mono, Consolas as fallback), always with tabular figures

**Character:** a plain system sans for words and a system mono for figures, so columns of counts, ids and dates line up like a departure board. No display face. The mono is JetBrains Mono (SIL OFL 1.1), a Basic Latin subset in 400 and 600 embedded as base64 in templates/board.html; see THIRD_PARTY_NOTICES.md.

### Hierarchy
- **Next line** (600, 22px, 1.3): the one next thing. The largest type on the page.
- **Week sentence** (400, 20px, figures in mono 600): Insights and the global board open with a sentence, not with figure tiles.
- **Panel item title** (600, 18px), **Brand** (700, 16px), **Row title** (400, 15px), **Heading** (600, 15px).
- **Body** (400, 14px, 1.45), **Table** and **Button** (13px), **Label** and row facts (12px in Ink-2).
- **Numeral** (mono, 12px): ids, dates, model object names, costs.

### Named Rules
**The Tabular Rule.** Every number, requirement id, date, duration, cost and model object is set in the mono with `tabular-nums`. Words stay in the sans.

## Layout

A single centred column (max 1600px, 28px side padding). Work tab: next line, delivery line, then the work list beside a 400px sticky panel. The panel shows "Where you left off" and the inbox until something is selected or a new requirement is started.

- **1099px and below:** one column. An open panel covers the page (the rest is inert, Esc or Close returns to the row).
- **640px and below:** 12px page padding, tabs on their own row, 44px targets, 16px inputs. Only the delivery line and wide tables scroll sideways, inside their own box.
- **Print:** the tabs, theme switch, filters, buttons and panel hide; the ground turns white.

## Elevation & Depth

Flat. There are no shadows anywhere. Depth comes from three tonal layers: navy shell, cool ground, white panels with a 1px rule. Interactive state is shown by tint (Rule-2 hover wash, teal 12% pressed wash), never by lift.

### Named Rules
**The Flat Board Rule.** Panels sit on the ground with a hairline border; nothing floats. A new surface adds a panel, not a shadow.

## Shapes

Small, firm corners: 2px for matrix squares and heat cells, 3px for chips, tags and state markers, 4px for buttons, inputs and forms, 6px for panels. The only round shapes are the station roundels and the shell pills; roundness is reserved for those. Lines are thick straight bars (5px on the delivery line) with no curves.

## Components

### Shell header
Navy band: brand, workspace, project select, the Work, Releases (only with publish stages) and Insights tabs (pressed tab has a light teal underline), then the connection state and the Light/Dark switch. The state is "Live" with a filled dot, "Not connected" with a ring, or "Snapshot of <time>". The audit log appears here only when it is broken.

### Next line
A 14px state marker (hatched when stuck or waiting), the sentence, a line saying why, and up to three buttons: Details, the action that settles it, and New requirement (the only primary button in the row).

### Delivery line (signature)
23px roundels with a 3.5px teal ring on a 5px bar: **ring** (nothing here), **solid** (work here), **hatch** (red, something is blocked or put off), **check** (Done). Each station is a filter button with `aria-pressed` and a full `aria-label`. The same roundel at 15px marks the state of each row.

### Work row
One button per row: roundel, id, title, date; under the title the reason it needs attention (bold; red only when stuck), then status, priority, type, project and the amber client-visible tag. Later and Earlier are closed `details`.

### Panel
Item: title, state, the reason it needs you, one primary action, then Change, Move, Put on hold and Add proof as outline buttons that open one small form in place. Below: what was asked, done when, what the agent understood, model objects, proof, relations, history. A form with typed text is never redrawn by a refresh.

### New requirement
Title, "What do you need?", "How will we know it is done?", type and priority. Live: Save requirement. Snapshot or lost connection: Copy for your agent, with a line saying how to get a board that saves.

### Insights
Week sentence, model health, step and priority, activity (84 days), proof, what touches what, facts, sessions, plain words. A column or panel with nothing in it is left out (priority, proof links, session columns). Counts and ids are links back to the work.

### Releases tab
The next line for publishing and **Record a publish** (primary button; the form opens in place and a refresh never redraws it while someone types), a grid of reports by stage, one waiting list per stage and the history, newest first. States are words with a date: Recorded, Already there, Failed (red), Unknown (Ink-2). The grid caption says the workspaces are not checked. The client copy has report names and publish dates only.

### Client view
Same structure without actions, sessions, cost, level, history, inbox and requirement wording. It speaks to the client: "Waiting for your yes".

## Do's and Don'ts

### Do:
- **Do** encode every state twice: roundel fill (ring, solid, hatch, check) plus words or a hatch, never colour alone.
- **Do** make every station and matrix cell a real filter with a full `aria-label`.
- **Do** set every figure, id, date and cost in the tabular mono.
- **Do** keep the global board to counts only; no titles, task names or model objects leave a workspace.
- **Do** honour `prefers-reduced-motion` (all transitions off, scrolls become instant) and print (tools hidden, white ground).

### Don't:
- **Don't** split work into client and developer lines, lists, counts or colours.
- **Don't** use amber for anything except client-visible work, or red for anything that is not blocked, deferred or broken.
- **Don't** replace the line with a grid of identical KPI cards plus a donut chart.
- **Don't** add shadows or floating cards; depth is the shell, the ground and the hairline.
- **Don't** show sessions, cost, tokens or the agent level in the client view.
